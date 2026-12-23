import { addDays, endOfMonth, endOfWeek, startOfMonth, startOfWeek } from "date-fns";
import { automaticCaptureBlock, CaptureBlockedError } from "@/lib/payments/capture-gate";

import { maybeRewardReferrer } from "@/lib/customer/referrals";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { alertAdmins } from "@/lib/notifications/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe/server";
import { cleanerPayOverride } from "@/lib/payments/pay-overrides";
import { planPayoutTransfers, type ExistingTransfer } from "@/lib/payments/payout-plan";

/** Off: customers are never charged for a cleaner waiting at the door. */
const WAITING_CHARGES_ENABLED = false;

export async function createManualPaymentIntent({
  amount,
  bookingId,
  customerId,
  stripeCustomerId,
}: {
  amount: number;
  bookingId?: string;
  customerId: string;
  stripeCustomerId?: string | null;
}) {
  const intent = await getStripe().paymentIntents.create(
    {
      amount,
      capture_method: "manual",
      currency: "gbp",
      customer: stripeCustomerId ?? undefined,
      metadata: {
        booking_id: bookingId ?? "",
        supabase_user_id: customerId,
      },
      setup_future_usage: "off_session",
    },
    bookingId
      ? { idempotencyKey: `manual_${bookingId}_${amount}`.slice(0, 255) }
      : undefined,
  );
  if (bookingId) {
    await createAdminClient()
      .from("bookings")
      .update({
        amount_total: amount,
        payment_status: "unpaid",
        stripe_payment_intent_id: intent.id,
      })
      .eq("id", bookingId)
      .eq("customer_id", customerId);
  }
  return intent;
}

export async function scheduleCleanerPayout(
  bookingId: string,
  charges: { visitChargeId?: string | null; waitingChargeId?: string | null } = {},
) {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "cleaner_id,amount_total,amount_cleaner,amount_platform,allocated_cleaners,access_penalty_pence,access_penalty_charged_at",
    )
    .eq("id", bookingId)
    .single();
  if (!booking?.cleaner_id) throw new Error("Assigned cleaner not found.");

  const { data: team } = await admin
    .from("booking_team_members")
    .select("cleaner_id,role")
    .eq("booking_id", bookingId);

  const cleanerIds = Array.from(
    new Set([
      booking.cleaner_id,
      ...((team ?? []).map((row) => row.cleaner_id as string)),
    ]),
  );
  const normalShare = Math.floor(
    Number(booking.amount_cleaner ?? 0) / Math.max(1, cleanerIds.length),
  );
  const grossShare = Math.floor(
    Number(booking.amount_total ?? 0) / Math.max(1, cleanerIds.length),
  );
  // A collected waiting charge goes to the cleaner who waited (primary),
  // less the same platform commission the booking was priced with.
  // Waiting charges are switched off, so none is ever passed to a cleaner.
  const waiting =
    WAITING_CHARGES_ENABLED &&
    booking.access_penalty_charged_at &&
    charges.waitingChargeId
      ? Number(booking.access_penalty_pence ?? 0)
      : 0;
  const bookingTotal = Number(booking.amount_total ?? 0);
  const commissionRate =
    bookingTotal > 0 ? Number(booking.amount_platform ?? 0) / bookingTotal : 0;
  const waitingCleanerShare = waiting - Math.round(waiting * commissionRate);

  let lastPayoutId: string | null = null;
  for (const cleanerId of cleanerIds) {
    const isPrimary = cleanerId === booking.cleaner_id;
    // An admin-set pay is this cleaner's whole pay for the booking.
    const override = await cleanerPayOverride(bookingId, cleanerId);
    const share = override ?? normalShare;
    const extraGross = isPrimary && override === null ? waiting : 0;
    const extra = isPrimary && override === null ? waitingCleanerShare : 0;
    if (share + extra <= 0) continue;
    const { data: cleaner } = await admin
      .from("cleaner_profiles")
      .select("payout_preference")
      .eq("id", cleanerId)
      .single();
    const today = new Date();
    const weekly = cleaner?.payout_preference !== "monthly";
    const periodStart = weekly
      ? startOfWeek(today, { weekStartsOn: 1 })
      : startOfMonth(today);
    const periodEnd = weekly
      ? endOfWeek(today, { weekStartsOn: 1 })
      : endOfMonth(today);
    const { data: existing } = await admin
      .from("payouts")
      .select("*")
      .eq("cleaner_id", cleanerId)
      .eq("period_start", periodStart.toISOString().slice(0, 10))
      .eq("period_end", periodEnd.toISOString().slice(0, 10))
      .eq("status", "pending")
      .maybeSingle();
    let payoutId: string;
    if (existing) {
      await admin
        .from("payouts")
        .update({
          gross_amount: Number(existing.gross_amount) + grossShare + extraGross,
          net_amount: Number(existing.net_amount) + share + extra,
          total_jobs: existing.total_jobs + 1,
        })
        .eq("id", existing.id);
      payoutId = existing.id as string;
    } else {
      const { data: payout, error } = await admin
        .from("payouts")
        .insert({
          cleaner_id: cleanerId,
          gross_amount: grossShare + extraGross,
          net_amount: share + extra,
          period_end: periodEnd.toISOString().slice(0, 10),
          period_start: periodStart.toISOString().slice(0, 10),
          status: "pending",
          total_jobs: 1,
        })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      payoutId = payout.id as string;
    }
    // Record which charge pays for this, so the transfer can name it as its
    // source (Stripe sends it once that charge's funds are available).
    const items = [
      {
        amount: share,
        booking_id: bookingId,
        cleaner_id: cleanerId,
        kind: "visit",
        payout_id: payoutId,
        // Stripe limits a sourced transfer to the charge. Pay any
        // underfunded visit from Mundoria's balance instead.
        stripe_charge_id: share <= grossShare ? (charges.visitChargeId ?? null) : null,
      },
      ...(extra > 0
        ? [
            {
              amount: extra,
              booking_id: bookingId,
              cleaner_id: cleanerId,
              kind: "waiting_charge",
              payout_id: payoutId,
              stripe_charge_id: charges.waitingChargeId ?? null,
            },
          ]
        : []),
    ];
    await admin
      .from("payout_items")
      .upsert(items, { onConflict: "payout_id,booking_id,kind" });
    lastPayoutId = payoutId;
  }
  return lastPayoutId;
}

/** Charge the saved card off-session (no hold) for a set amount. */
export async function chargeSavedCard({
  amount,
  bookingId,
  customerId,
  kind,
  paymentMethodId,
}: {
  amount: number;
  bookingId: string;
  customerId: string;
  kind: "visit" | "waiting_charge" | "extra_time";
  paymentMethodId: string | null;
}) {
  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("stripe_customer_id")
    .eq("id", customerId)
    .single();
  if (!paymentMethodId || !profile?.stripe_customer_id) {
    throw new Error("No saved card to charge.");
  }
  const intent = await getStripe().paymentIntents.create(
    {
      amount,
      confirm: true,
      currency: "gbp",
      customer: profile.stripe_customer_id,
      description:
        kind === "waiting_charge"
          ? "Mundoria waiting charge"
          : kind === "extra_time"
            ? "Mundoria extra cleaning time"
            : "Mundoria cleaning visit",
      metadata: { booking_id: bookingId, kind, supabase_user_id: customerId },
      off_session: true,
      payment_method: paymentMethodId,
    },
    { idempotencyKey: `charge_${kind}_${bookingId}_${amount}`.slice(0, 255) },
  );
  if (intent.status !== "succeeded") {
    throw new Error(`Charge ended in status ${intent.status}.`);
  }
  return intent;
}

export function chargeIdOf(intent: { latest_charge?: unknown }) {
  const charge = intent.latest_charge;
  if (!charge) return null;
  return typeof charge === "string" ? charge : (charge as { id: string }).id;
}

/**
 * Take the held visit payment. Automatic callers (the next-day cron) pass
 * `automatic: true`: the booking is re-read and the charge refused unless
 * the visit was delivered (F01), so a stale snapshot can't charge a visit
 * that was cancelled, paused or never checked out in the meantime. Admin
 * "capture now" stays a deliberate manual action.
 */
export async function captureBookingPayment(
  bookingId: string,
  options: { automatic?: boolean } = {},
) {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "stripe_payment_intent_id,payment_status,amount_total,customer_id,stripe_payment_method_id,access_penalty_pence,access_penalty_payment_intent_id,status,payment_capture_paused_at,payment_write_off_at",
    )
    .eq("id", bookingId)
    .single();
  if (options.automatic && booking) {
    const block = automaticCaptureBlock(booking);
    if (block) throw new CaptureBlockedError(block);
  }
  if (!booking?.stripe_payment_intent_id) {
    throw new Error("Booking has no PaymentIntent.");
  }
  const stripe = getStripe();
  let intent = await stripe.paymentIntents.retrieve(
    booking.stripe_payment_intent_id,
  );
  if (intent.status === "requires_capture") {
    intent = await stripe.paymentIntents.capture(intent.id);
  } else if (intent.status === "canceled") {
    // The hold lapsed (card holds last about 7 days, e.g. while a dispute
    // was open). Charge the saved card directly instead.
    intent = await chargeSavedCard({
      amount: Number(booking.amount_total ?? 0),
      bookingId,
      customerId: booking.customer_id,
      kind: "visit",
      paymentMethodId: booking.stripe_payment_method_id,
    });
  } else if (intent.status !== "succeeded") {
    throw new Error(`PaymentIntent cannot be captured from ${intent.status}.`);
  }
  await admin
    .from("bookings")
    .update({
      payment_capture_attempt_count: 0,
      payment_capture_failed_at: null,
      payment_capture_failure_reason: null,
      payment_capture_scheduled_for: null,
      payment_captured_at: new Date().toISOString(),
      payment_status: "released",
      stripe_payment_intent_id: intent.id,
    })
    .eq("id", bookingId);

  // Waiting charge: its own payment, so the main hold amount never changes.
  let waitingChargeId: string | null = null;
  // Waiting charges are switched off; a stored amount is never taken.
  const penalty = WAITING_CHARGES_ENABLED ? Number(booking.access_penalty_pence ?? 0) : 0;
  if (penalty > 0 && !booking.access_penalty_payment_intent_id) {
    try {
      const waiting = await chargeSavedCard({
        amount: penalty,
        bookingId,
        customerId: booking.customer_id,
        kind: "waiting_charge",
        paymentMethodId: booking.stripe_payment_method_id,
      });
      waitingChargeId = chargeIdOf(waiting);
      await admin
        .from("bookings")
        .update({
          access_penalty_charged_at: new Date().toISOString(),
          access_penalty_payment_intent_id: waiting.id,
        })
        .eq("id", bookingId);
    } catch (error) {
      await alertAdmins(
        "payment_failed",
        "A waiting charge could not be taken",
        `The visit was paid, but the separate waiting charge of £${(penalty / 100).toFixed(2)} failed. ${error instanceof Error ? error.message : ""}`.trim(),
        { booking_id: bookingId },
      );
    }
  }

  let payoutId: string | null = null;
  try {
    payoutId = await scheduleCleanerPayout(bookingId, {
      visitChargeId: chargeIdOf(intent),
      waitingChargeId,
    });
  } catch (error) {
    await alertAdmins(
      "payout_failed",
      "A cleaner could not be paid",
      error instanceof Error
        ? `We could not set up this cleaner’s payout. ${error.message}`
        : "We could not set up this cleaner’s payout.",
      { booking_id: bookingId },
    );
  }
  // Approved extra time on the day: its own payment, added to the payout.
  try {
    const { chargeApprovedExtraTime } = await import("@/lib/bookings/extra-time");
    await chargeApprovedExtraTime(bookingId);
  } catch {
    // Failures are recorded and alerted inside; never block the capture.
  }
  try {
    await maybeRewardReferrer(bookingId);
  } catch {
    // Referral rewards should not block payment capture.
  }
  // Invoice, commission invoice and settlement statement, now that it's paid.
  // The daily sweep retries anything that fails here.
  try {
    const { issueBookingDocuments } = await import("@/lib/finance-docs/issue");
    await issueBookingDocuments(bookingId);
  } catch (error) {
    console.error("[capture] financial documents", error);
  }
  await sendRatingRequest(bookingId).catch(() => undefined);
  return { intentId: intent.id, payoutId };
}

/** The day after the clean (at capture): ask the customer to rate it. */
async function sendRatingRequest(bookingId: string) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("bookings")
    .select(
      "scheduled_date,scheduled_start_time,service_type,customer:profiles!bookings_customer_id_fkey(email,full_name,notification_preferences)",
    )
    .eq("id", bookingId)
    .single();
  const customer = (Array.isArray(data?.customer) ? data?.customer[0] : data?.customer) as
    | { email?: string | null; full_name?: string | null; notification_preferences?: { email?: boolean } | null }
    | null
    | undefined;
  if (!customer?.email || customer.notification_preferences?.email === false) return;
  const { count } = await admin
    .from("ratings")
    .select("id", { count: "exact", head: true })
    .eq("booking_id", bookingId);
  if (count) return;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
  await sendBrandedEmail({
    data: {
      appUrl,
      bookingId,
      bookingUrl: `${appUrl}/booking/${bookingId}`,
      firstName: customer.full_name?.split(" ")[0],
      scheduledDate: data?.scheduled_date,
      scheduledTime: String(data?.scheduled_start_time ?? "").slice(0, 5),
      serviceName: String(data?.service_type ?? "").replaceAll("_", " "),
    },
    template: "customer.rating_request",
    to: customer.email,
  });
}

export async function refundBookingPayment(
  bookingId: string,
  amount?: number,
) {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "payment_status,stripe_payment_intent_id,customer:profiles!bookings_customer_id_fkey(email,full_name,notification_preferences)",
    )
    .eq("id", bookingId)
    .single();
  if (!booking?.stripe_payment_intent_id) {
    throw new Error("Booking has no PaymentIntent.");
  }
  const stripe = getStripe();
  const intent = await stripe.paymentIntents.retrieve(
    booking.stripe_payment_intent_id,
  );
  let refundedPence = 0;
  let settled = false;
  if (intent.status === "succeeded") {
    // What has already gone back to the card, so a retried request or a
    // second admin action can't refund the same money twice.
    const existing = await stripe.refunds.list({
      limit: 100,
      payment_intent: intent.id,
    });
    const alreadyRefunded = existing.data
      .filter((refund) => refund.status === "succeeded" || refund.status === "pending")
      .reduce((sum, refund) => sum + refund.amount, 0);
    const captured = intent.amount_received ?? 0;
    if (captured > 0 && alreadyRefunded >= captured) {
      throw new Error("This booking has already been fully refunded.");
    }
    if (amount != null && alreadyRefunded + amount > captured) {
      throw new Error(
        `Only £${((captured - alreadyRefunded) / 100).toFixed(2)} is left to refund on this booking.`,
      );
    }
    const refund = await stripe.refunds.create(
      {
        amount,
        payment_intent: intent.id,
        reason: "requested_by_customer",
      },
      // Same booking + same starting point = same key, so Stripe returns
      // the original refund instead of paying out a second time.
      { idempotencyKey: `mundoria-refund-${bookingId}-${alreadyRefunded}` },
    );
    refundedPence = refund.amount;
    settled = captured > 0 && alreadyRefunded + refundedPence >= captured;
  } else if (!["canceled", "requires_payment_method"].includes(intent.status)) {
    // An uncaptured hold is released, not refunded: nothing was charged.
    await stripe.paymentIntents.cancel(intent.id);
    settled = true;
  }
  await admin
    .from("bookings")
    .update({
      // Only a full refund (or a released hold) settles the payment. A
      // partial refund leaves the status alone; callers that close the
      // booking out (e.g. customer cancellation with a fee) set it.
      payment_status: settled ? "refunded" : booking.payment_status,
      payment_capture_scheduled_for: null,
    })
    .eq("id", bookingId);

  // A credit note for each refund against an issued invoice.
  if (refundedPence > 0) {
    try {
      const { issueCreditNotesForBooking } = await import("@/lib/finance-docs/issue");
      await issueCreditNotesForBooking(bookingId);
    } catch (error) {
      console.error("[refund] credit note", error);
    }
  }

  // Money actually came back to the card: tell the customer.
  const customer = (Array.isArray(booking.customer) ? booking.customer[0] : booking.customer) as
    | { email?: string | null; full_name?: string | null; notification_preferences?: { email?: boolean } | null }
    | null
    | undefined;
  if (refundedPence > 0 && customer?.email && customer.notification_preferences?.email !== false) {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    await sendBrandedEmail({
      data: {
        amount: `£${(refundedPence / 100).toFixed(2)}`,
        appUrl,
        bookingId,
        bookingUrl: `${appUrl}/booking/${bookingId}`,
        firstName: customer.full_name?.split(" ")[0],
      },
      template: "customer.refund_issued",
      to: customer.email,
    }).catch(() => undefined);
  }

  // ADM-12.01: claw back proportional cleaner pay already scheduled or paid.
  if (refundedPence > 0) {
    try {
      const { clawbackCleanerPayForRefund } = await import("@/lib/payments/ledger");
      await clawbackCleanerPayForRefund({
        bookingId,
        refundedPence,
        totalChargedPence: intent.amount_received ?? intent.amount ?? null,
      });
    } catch (error) {
      console.error("[refund] cleaner clawback", error);
    }
  }
  return intent.id;
}

export async function processCleanerPayout(
  payoutId: string,
  options: { claimed?: boolean } = {},
) {
  const admin = createAdminClient();
  const {
    applyPendingDebitsToPayout,
    heldBookingIdsForPayout,
  } = await import("@/lib/payments/ledger");
  // Audit F03: one run at a time. Claim the payout (a caller that already
  // claimed it passes claimed), so the cron, an admin and a double click
  // can't send it at once, and a paid payout is never sent again.
  if (!options.claimed) {
    const { data: claimed } = await admin
      .from("payouts")
      .update({ status: "processing" })
      .eq("id", payoutId)
      .in("status", ["pending", "failed"])
      .select("id");
    if (!claimed?.length) {
      throw new PayoutNotClaimableError();
    }
  }

  try {
    // Fold any still-pending ledger debits in, now that only this run can.
    await applyPendingDebitsToPayout(payoutId);
    return await sendClaimedPayout(admin, payoutId, heldBookingIdsForPayout);
  } catch (error) {
    // Never leave it stuck as processing: failed payouts can be retried,
    // and the retry only sends what Stripe hasn't already sent.
    await admin
      .from("payouts")
      .update({
        failed_at: new Date().toISOString(),
        failure_reason: (error instanceof Error ? error.message : String(error)).slice(0, 500),
        status: "failed",
      })
      .eq("id", payoutId)
      .eq("status", "processing");
    throw error;
  }
}

export class PayoutNotClaimableError extends Error {
  constructor() {
    super("This payout is already being sent or has been paid.");
    this.name = "PayoutNotClaimableError";
  }
}

async function sendClaimedPayout(
  admin: ReturnType<typeof createAdminClient>,
  payoutId: string,
  heldBookingIdsForPayout: (id: string) => Promise<Set<string>>,
) {
  const { data: payout } = await admin
    .from("payouts")
    .select("*,profile:profiles!payouts_cleaner_id_fkey(stripe_account_id,email,full_name)")
    .eq("id", payoutId)
    .single();
  if (!payout?.profile?.stripe_account_id) {
    throw new Error("Cleaner Stripe account is missing.");
  }
  const stripe = getStripe();
  const destination = payout.profile.stripe_account_id as string;
  const transferGroup = `payout_${payout.id}`;
  const heldBookings = await heldBookingIdsForPayout(payoutId);
  const { data: items } = await admin
    .from("payout_items")
    .select("id,amount,booking_id,stripe_charge_id,stripe_transfer_id")
    .eq("payout_id", payout.id)
    .order("created_at");

  // What Stripe has already sent for this payout, whatever our rows say.
  const existing: ExistingTransfer[] = [];
  for await (const transfer of stripe.transfers.list({ limit: 100, transfer_group: transferGroup })) {
    existing.push({
      amount: transfer.amount,
      amount_reversed: transfer.amount_reversed ?? 0,
      id: transfer.id,
      payoutItemId: (transfer.metadata?.payout_item_id as string | undefined) ?? null,
    });
  }
  const plan = planPayoutTransfers({
    existing,
    heldBookingIds: heldBookings,
    items: (items ?? []).map((item) => ({
      amount: Number(item.amount),
      booking_id: (item.booking_id as string | null) ?? null,
      id: item.id as string,
      stripe_charge_id: (item.stripe_charge_id as string | null) ?? null,
      stripe_transfer_id: (item.stripe_transfer_id as string | null) ?? null,
    })),
    netAmount: Number(payout.net_amount),
  });

  // Sent by Stripe but never written back: record it, don't send again.
  for (const { itemId, transferId } of plan.record) {
    await admin
      .from("payout_items")
      .update({ stripe_transfer_id: transferId, transferred_at: new Date().toISOString() })
      .eq("id", itemId)
      .is("stripe_transfer_id", null);
  }

  // Pay each booking's share from its own charge (source_transaction), so
  // the transfer waits for that charge's funds instead of failing on the
  // available balance. Items on a held booking (open chargeback) stay on
  // the payout until released.
  const transferIds = [...plan.transferIds];
  for (const send of plan.send) {
    const transfer = await stripe.transfers.create(
      {
        amount: send.amount,
        currency: "gbp",
        destination,
        metadata: { payout_id: payout.id, payout_item_id: send.itemId },
        ...(send.sourceTransaction ? { source_transaction: send.sourceTransaction } : {}),
        transfer_group: transferGroup,
      },
      // One key per item: a repeat returns the first transfer (or errors if
      // the amount changed) instead of paying again.
      { idempotencyKey: `payout_item_${send.itemId}` },
    );
    await admin
      .from("payout_items")
      .update({ stripe_transfer_id: transfer.id, transferred_at: new Date().toISOString() })
      .eq("id", send.itemId);
    transferIds.push(transfer.id);
  }
  // Anything not covered by recorded items (payouts from before items
  // existed) goes as one plain transfer, keyed by what was already sent.
  if (plan.rest > 0) {
    const transfer = await stripe.transfers.create(
      {
        amount: plan.rest,
        currency: "gbp",
        destination,
        metadata: { payout_id: payout.id },
        transfer_group: transferGroup,
      },
      { idempotencyKey: `payout_rest_${payout.id}_${plan.alreadySent}` },
    );
    transferIds.push(transfer.id);
  }
  const hasHeldUnpaid = plan.heldUnpaid;
  await admin
    .from("payouts")
    .update({
      failed_at: null,
      failure_reason: null,
      processed_at: hasHeldUnpaid ? null : new Date().toISOString(),
      // Keep pending while chargeback holds still block visit items (ADM-12.01).
      status: hasHeldUnpaid ? "pending" : "paid",
      stripe_transfer_id: transferIds[0] ?? null,
    })
    .eq("id", payout.id);

  const email = payout.profile.email as string | null;
  if (email && !hasHeldUnpaid) {
    await sendBrandedEmail({
      data: {
        amount: `£${(Number(payout.net_amount) / 100).toFixed(2)}`,
        appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "",
        firstName: (payout.profile.full_name as string | null)?.split(" ")[0],
        period: `${payout.period_start} to ${payout.period_end}`,
        transferId: transferIds[0],
      },
      template: "cleaner.payout_completed",
      to: email,
    }).catch(() => undefined);
  }
  return { id: transferIds[0] ?? "" };
}

export function payoutDueDate(preference: "weekly" | "monthly") {
  const now = new Date();
  return preference === "weekly"
    ? addDays(endOfWeek(now, { weekStartsOn: 1 }), 1)
    : addDays(endOfMonth(now), 1);
}

/**
 * Add one extra amount (e.g. approved extra time) to a cleaner's current
 * pending payout, with the charge it came from. Used when the visit's own
 * payout already exists, so the visit isn't counted twice.
 */
export async function addPayoutAmount({
  bookingId,
  chargeId,
  cleanerId,
  grossPence,
  kind,
  netPence,
}: {
  bookingId: string;
  chargeId: string | null;
  cleanerId: string;
  grossPence: number;
  kind: "extra_time" | "tip" | "waiting_charge";
  netPence: number;
}) {
  if (netPence <= 0) return null;
  if (kind === "waiting_charge" && !WAITING_CHARGES_ENABLED) return null;
  // An admin-set pay already covers everything for this booking.
  if ((await cleanerPayOverride(bookingId, cleanerId)) !== null) return null;
  const admin = createAdminClient();
  const { data: cleaner } = await admin
    .from("cleaner_profiles")
    .select("payout_preference")
    .eq("id", cleanerId)
    .single();
  const today = new Date();
  const weekly = cleaner?.payout_preference !== "monthly";
  const periodStart = (weekly ? startOfWeek(today, { weekStartsOn: 1 }) : startOfMonth(today))
    .toISOString()
    .slice(0, 10);
  const periodEnd = (weekly ? endOfWeek(today, { weekStartsOn: 1 }) : endOfMonth(today))
    .toISOString()
    .slice(0, 10);
  const { data: existing } = await admin
    .from("payouts")
    .select("id,gross_amount,net_amount")
    .eq("cleaner_id", cleanerId)
    .eq("period_start", periodStart)
    .eq("period_end", periodEnd)
    .eq("status", "pending")
    .maybeSingle();
  let payoutId = existing?.id as string | undefined;
  if (existing) {
    await admin
      .from("payouts")
      .update({
        gross_amount: Number(existing.gross_amount) + grossPence,
        net_amount: Number(existing.net_amount) + netPence,
      })
      .eq("id", existing.id);
  } else {
    const { data: created, error } = await admin
      .from("payouts")
      .insert({
        cleaner_id: cleanerId,
        gross_amount: grossPence,
        net_amount: netPence,
        period_end: periodEnd,
        period_start: periodStart,
        status: "pending",
        total_jobs: 0,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    payoutId = created.id as string;
  }
  const { data: item } = await admin
    .from("payout_items")
    .select("id,amount")
    .eq("payout_id", payoutId!)
    .eq("booking_id", bookingId)
    .eq("kind", kind)
    .maybeSingle();
  if (item) {
    await admin
      .from("payout_items")
      .update({
        amount: Number(item.amount) + netPence,
        // Two separate charges can't both be the transfer's source; send
        // the combined amount as a plain transfer instead.
        stripe_charge_id: null,
      })
      .eq("id", item.id);
  } else {
    await admin.from("payout_items").insert({
      amount: netPence,
      booking_id: bookingId,
      cleaner_id: cleanerId,
      kind,
      payout_id: payoutId!,
      stripe_charge_id: netPence <= grossPence ? chargeId : null,
    });
  }
  return payoutId!;
}
