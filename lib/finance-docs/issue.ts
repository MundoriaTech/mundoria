import type Stripe from "stripe";

import { bookingServiceName } from "@/lib/customer/services";
import {
  getDocumentSettings,
  londonDate,
  vatActive,
  vatInside,
  type DocumentSettings,
} from "@/lib/finance-docs/settings";
import { getStripe } from "@/lib/stripe/server";
import { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

export type DocType = "invoice" | "settlement" | "commission" | "credit_note";

/** Everything a document shows, frozen at issue. The PDF is drawn from this alone. */
export type DocSnapshot = {
  title: string;
  subtitle?: string;
  parties: Array<{ heading: string; lines: string[] }>;
  details: Array<[string, string]>;
  lines: Array<{ label: string; amountPence: number }>;
  totals: Array<{ label: string; amountPence: number; strong?: boolean }>;
  notes: string[];
  meta: {
    bookingRef?: string;
    kind: "visit" | "cancellation_fee" | "settlement" | "commission" | "refund";
    supplyModel: DocumentSettings["supply_model"];
    vatActive: boolean;
    vatRatePercent: number;
    stripeChargeId?: string;
    stripeRefundId?: string;
  };
};

export type FinancialDocument = {
  booking_id: string | null;
  cleaner_id: string | null;
  customer_id: string | null;
  doc_type: DocType;
  id: string;
  issued_at: string;
  number: string;
  related_document_id: string | null;
  snapshot: DocSnapshot;
  source_ref: string;
  total_pence: number;
  vat_pence: number;
};

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  commission: "Commission invoice",
  credit_note: "Credit note",
  invoice: "Customer invoice",
  settlement: "Settlement statement",
};

const ref = (id: string) => id.slice(0, 8).toUpperCase();

/** Join address parts, skipping any already contained in an earlier part. */
function addressLine(parts: Array<string | null | undefined>) {
  const kept: string[] = [];
  for (const part of parts) {
    const value = (part ?? "").trim();
    if (!value) continue;
    const squash = (text: string) => text.toLowerCase().replace(/\s+/g, "");
    if (kept.some((earlier) => squash(earlier).includes(squash(value)))) continue;
    kept.push(value);
  }
  return kept.join(", ");
}
export const cleanerRef = (id: string) => `CL-${id.slice(0, 8).toUpperCase()}`;
const one = <T,>(value: T | T[] | null | undefined) => (Array.isArray(value) ? value[0] : value) ?? null;
const ukDay = (value: string | null | undefined) =>
  value
    ? new Date(value.length === 10 ? `${value}T12:00:00Z` : value).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        timeZone: "Europe/London",
        year: "numeric",
      })
    : "";

let previewing = false;
let previewSeq = 0;

/**
 * Build documents without issuing them: nothing is saved and no number is
 * used. For checking layouts and figures before going live.
 */
export async function previewDocuments<T>(run: () => Promise<T>) {
  previewing = true;
  previewSeq = 0;
  try {
    return await run();
  } finally {
    previewing = false;
  }
}

async function issue(
  admin: Admin,
  input: {
    bookingId?: string | null;
    cleanerId?: string | null;
    customerId?: string | null;
    docType: DocType;
    relatedId?: string | null;
    snapshot: DocSnapshot;
    sourceRef: string;
    totalPence: number;
    vatPence: number;
  },
) {
  if (previewing) {
    previewSeq += 1;
    const prefix = { commission: "PLT", credit_note: "CN", invoice: "INV", settlement: "CLN" }[input.docType];
    return {
      booking_id: input.bookingId ?? null,
      cleaner_id: input.cleanerId ?? null,
      customer_id: input.customerId ?? null,
      doc_type: input.docType,
      id: `preview-${previewSeq}`,
      issued_at: new Date().toISOString(),
      number: `PREVIEW-${prefix}-${String(previewSeq).padStart(3, "0")}`,
      related_document_id: input.relatedId ?? null,
      snapshot: input.snapshot,
      source_ref: input.sourceRef,
      total_pence: input.totalPence,
      vat_pence: input.vatPence,
    } satisfies FinancialDocument;
  }
  const { data, error } = await admin.rpc("issue_financial_document", {
    p_booking_id: input.bookingId ?? null,
    p_cleaner_id: input.cleanerId ?? null,
    p_customer_id: input.customerId ?? null,
    p_doc_type: input.docType,
    p_related_document_id: input.relatedId ?? null,
    p_snapshot: input.snapshot,
    p_source_ref: input.sourceRef,
    p_total_pence: input.totalPence,
    p_vat_pence: input.vatPence,
  });
  if (error) throw new Error(`Couldn't issue ${input.docType}: ${error.message}`);
  return one(data as FinancialDocument | FinancialDocument[] | null) as FinancialDocument;
}

function mundoriaLines(settings: DocumentSettings, withVat: boolean) {
  return [
    settings.company_name,
    settings.registered_office,
    settings.company_number ? `Company number ${settings.company_number}` : "",
    withVat && settings.vat_number ? `VAT number ${settings.vat_number}` : "",
    settings.support_email,
  ].filter(Boolean);
}

async function existingRefs(admin: Admin, refs: string[]) {
  if (!refs.length) return new Map<string, FinancialDocument>();
  const { data } = await admin.from("financial_documents").select("*").in("source_ref", refs);
  return new Map(((data ?? []) as FinancialDocument[]).map((doc) => [doc.source_ref, doc]));
}

/** When a booking's visit payment was taken, or null if it hasn't been. */
function capturedAt(booking: { payment_captured_at?: string | null; payment_status?: string | null; updated_at?: string | null }) {
  if (booking.payment_captured_at) return booking.payment_captured_at;
  if (booking.payment_status === "released") return booking.updated_at ?? null;
  return null;
}

/**
 * Issue a booking's documents once its visit payment has been taken: the
 * customer invoice, then per cleaner a commission invoice (agent model)
 * and a settlement statement. Safe to call repeatedly: each document is
 * issued once, and cleaner documents wait until the cleaner's pay is
 * recorded.
 */
export async function issueBookingDocuments(bookingId: string, settingsIn?: DocumentSettings) {
  const admin = createAdminClient();
  const settings = settingsIn ?? (await getDocumentSettings());
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id,customer_id,cleaner_id,status,payment_status,payment_captured_at,updated_at,service_type,is_recurring,scheduled_date,scheduled_start_time,estimated_duration_hours,amount_total,discount_pence,setup_fee_pence,access_penalty_pence,access_penalty_charged_at,address:addresses(address_line_1,address_line_2,city,postcode),customer:profiles!bookings_customer_id_fkey(full_name,email)",
    )
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking) return { issued: [] as FinancialDocument[], skipped: "Booking not found." };
  const captured = capturedAt(booking);
  if (!captured) return { issued: [], skipped: "Payment not taken yet." };
  if (londonDate(new Date(captured)) < settings.documents_from) {
    return { issued: [], skipped: "Charged before documents started." };
  }
  const { data: legacy } = await admin.from("booking_invoices").select("booking_id").eq("booking_id", bookingId).maybeSingle();
  if (legacy) return { issued: [], skipped: "Has an earlier MUN- invoice." };

  const [{ data: addOns }, { data: extraTime }, { data: items }] = await Promise.all([
    admin.from("booking_add_ons").select("label,amount").eq("booking_id", bookingId).order("created_at"),
    admin
      .from("booking_time_extensions")
      .select("minutes,amount_pence")
      .eq("booking_id", bookingId)
      .eq("status", "charged")
      .order("created_at"),
    admin
      .from("payout_items")
      .select("cleaner_id,kind,amount,payout_id")
      .eq("booking_id", bookingId),
  ]);

  const cleanerIds = Array.from(
    new Set([...(items ?? []).map((item) => item.cleaner_id as string), booking.cleaner_id as string | null].filter(Boolean)),
  ) as string[];
  const { data: cleanerProfiles } = cleanerIds.length
    ? await admin.from("profiles").select("id,full_name").in("id", cleanerIds)
    : { data: [] as Array<{ full_name: string | null; id: string }> };
  const cleanerName = new Map((cleanerProfiles ?? []).map((row) => [row.id as string, (row.full_name as string | null) ?? "Your cleaner"]));

  const sourceRefs = [
    `invoice:booking:${bookingId}`,
    ...cleanerIds.flatMap((id) => [`commission:${bookingId}:${id}`, `settlement:${bookingId}:${id}`]),
  ];
  const existing = await existingRefs(admin, sourceRefs);
  const issued: FinancialDocument[] = [];
  const now = new Date();
  const vatOn = vatActive(settings, now);
  const agent = settings.supply_model === "agent";
  const bookingRef = ref(bookingId);
  const serviceName = bookingServiceName(booking);
  const customer = one(booking.customer) as { email?: string | null; full_name?: string | null } | null;
  const address = one(booking.address) as Record<string, string | null> | null;

  // ---- Customer invoice -------------------------------------------------
  const total = Number(booking.amount_total ?? 0);
  const discount = Math.max(0, Number(booking.discount_pence ?? 0));
  // Mundoria's own one-off charge: its own line, never part of the cleaning
  // price or the cleaner's commission.
  const setupFee = Math.max(0, Number(booking.setup_fee_pence ?? 0));
  const addOnRows = (addOns ?? []).map((row) => ({ amountPence: Number(row.amount ?? 0), label: `Add-on: ${row.label ?? "Extra"}` }));
  const addOnTotal = addOnRows.reduce((sum, row) => sum + row.amountPence, 0);
  const hours = Number(booking.estimated_duration_hours ?? 0);
  const lines: DocSnapshot["lines"] = [
    {
      amountPence: Math.max(0, total - setupFee + discount - addOnTotal),
      label: `${serviceName}${hours > 0 ? ` (${Number(hours.toFixed(2))} hours)` : ""}`,
    },
    ...addOnRows,
    ...(discount > 0 ? [{ amountPence: -discount, label: "Discount (funded by Mundoria)" }] : []),
    ...(setupFee > 0 ? [{ amountPence: setupFee, label: `Setup fee, first booking at this address (charged by ${settings.company_name})` }] : []),
    ...(extraTime ?? []).map((row) => ({
      amountPence: Number(row.amount_pence ?? 0),
      label: `Extra time on the day (${Number(row.minutes)} minutes)`,
    })),
    ...(booking.access_penalty_charged_at && Number(booking.access_penalty_pence ?? 0) > 0
      ? [{ amountPence: Number(booking.access_penalty_pence), label: "Waiting charge (cleaner kept waiting)" }]
      : []),
  ];
  const invoiceTotal = lines.reduce((sum, line) => sum + line.amountPence, 0);
  const team = cleanerIds.map((id) => `${cleanerName.get(id)} (${cleanerRef(id)})`);

  let invoice = existing.get(`invoice:booking:${bookingId}`) ?? null;
  if (!invoice) {
    const invoiceVat = !agent && vatOn ? vatInside(invoiceTotal, settings.vat_rate_percent) : 0;
    const supplier = agent
      ? {
          heading: "Cleaning supplied by",
          lines: [...(team.length ? team : ["Your Mundoria cleaner"]), `c/o ${settings.company_name}`, settings.registered_office].filter(Boolean),
        }
      : { heading: "From", lines: mundoriaLines(settings, vatOn) };
    const billedTo = {
      heading: "Billed to",
      lines: [
        customer?.full_name ?? "Customer",
        customer?.email ?? "",
        address ? addressLine([address.address_line_1, address.address_line_2, address.city, address.postcode]) : "",
      ].filter(Boolean),
    };
    invoice = await issue(admin, {
      bookingId,
      customerId: booking.customer_id as string,
      docType: "invoice",
      snapshot: {
        details: [
          ["Invoice date", ukDay(now.toISOString())],
          ["Booking reference", bookingRef],
          ["Visit", `${ukDay(booking.scheduled_date as string)} at ${String(booking.scheduled_start_time).slice(0, 5)}`],
          ["Paid", `${ukDay(captured)} by card`],
        ],
        lines,
        meta: { bookingRef, kind: "visit", supplyModel: settings.supply_model, vatActive: !agent && vatOn, vatRatePercent: settings.vat_rate_percent },
        notes: [
          agent
            ? `The cleaning was supplied by an independent self-employed cleaner. ${settings.company_name} arranged the booking and took payment as their agent.`
            : `Cleaning supplied by ${settings.company_name}.`,
          invoiceVat ? "" : agent ? "No VAT is charged on this clean." : "No VAT is charged.",
          "This invoice is also your receipt: the total has been paid in full.",
          `Questions? Email ${settings.support_email} quoting booking ${bookingRef}.`,
        ].filter(Boolean),
        parties: [supplier, billedTo],
        subtitle: agent ? `Issued by ${settings.company_name} on behalf of the cleaner` : undefined,
        title: "Invoice",
        totals: [
          { amountPence: invoiceTotal, label: "Total", strong: true },
          ...(invoiceVat ? [{ amountPence: invoiceVat, label: `Includes VAT at ${settings.vat_rate_percent}%` }] : []),
          { amountPence: invoiceTotal, label: "Paid" },
        ],
      },
      sourceRef: `invoice:booking:${bookingId}`,
      totalPence: invoiceTotal,
      vatPence: invoiceVat,
    });
    issued.push(invoice);
  }

  // ---- Per cleaner: commission invoice, then settlement statement --------
  const payByCleaner = new Map<string, Array<{ amount: number; kind: string }>>();
  for (const item of items ?? []) {
    if (item.kind === "tip") continue;
    const list = payByCleaner.get(item.cleaner_id as string) ?? [];
    list.push({ amount: Number(item.amount ?? 0), kind: item.kind as string });
    payByCleaner.set(item.cleaner_id as string, list);
  }
  if (!payByCleaner.size) return { issued, skipped: issued.length ? undefined : "Cleaner pay not recorded yet." };
  const totalPay = Array.from(payByCleaner.values()).flat().reduce((sum, item) => sum + item.amount, 0);
  // What the cleaner's work was sold for: the setup fee is Mundoria's alone.
  const cleaningTotal = invoiceTotal - setupFee;
  const totalCommission = cleaningTotal - totalPay;
  const kindLabel: Record<string, string> = {
    extra_time: "Extra time",
    visit: "Your pay for the visit",
    waiting_charge: "Your share of the waiting charge",
  };

  for (const [cleanerId, pay] of Array.from(payByCleaner.entries())) {
    const earnings = pay.reduce((sum, item) => sum + item.amount, 0);
    // A cleaner's share of what the customer paid, in proportion to their pay.
    const share = totalPay > 0 ? Math.round((cleaningTotal * earnings) / totalPay) : 0;
    const commission = share - earnings;
    const name = cleanerName.get(cleanerId) ?? "Cleaner";
    const toCleaner = { heading: "To", lines: [name, `Cleaner ID ${cleanerRef(cleanerId)}`] };

    let commissionDoc = existing.get(`commission:${bookingId}:${cleanerId}`) ?? null;
    if (agent && commission > 0 && !commissionDoc) {
      const commissionVat = vatOn ? vatInside(commission, settings.vat_rate_percent) : 0;
      commissionDoc = await issue(admin, {
        bookingId,
        cleanerId,
        docType: "commission",
        relatedId: invoice.id,
        snapshot: {
          details: [
            ["Invoice date", ukDay(now.toISOString())],
            ["Booking reference", bookingRef],
            ["Customer invoice", invoice.number],
            ["Visit", ukDay(booking.scheduled_date as string)],
          ],
          lines: [{ amountPence: commission, label: `Mundoria commission for booking ${bookingRef}` }],
          meta: { bookingRef, kind: "commission", supplyModel: settings.supply_model, vatActive: vatOn, vatRatePercent: settings.vat_rate_percent },
          notes: [
            "Already deducted from the customer's payment before your payout. There is nothing to pay.",
            commissionVat ? "" : "No VAT is charged.",
          ].filter(Boolean),
          parties: [{ heading: "From", lines: mundoriaLines(settings, vatOn) }, toCleaner],
          title: "Commission invoice",
          totals: [
            { amountPence: commission, label: "Total", strong: true },
            ...(commissionVat ? [{ amountPence: commissionVat, label: `Includes VAT at ${settings.vat_rate_percent}%` }] : []),
          ],
        },
        sourceRef: `commission:${bookingId}:${cleanerId}`,
        totalPence: commission,
        vatPence: commissionVat,
      });
      issued.push(commissionDoc);
    }

    if (!existing.get(`settlement:${bookingId}:${cleanerId}`)) {
      const settlementLines: DocSnapshot["lines"] = agent
        ? [
            {
              amountPence: share,
              label: team.length > 1 ? "Your share of what the customer paid" : "Customer paid for this booking",
            },
            commission >= 0
              ? {
                  amountPence: -commission,
                  label: commissionDoc ? `Mundoria commission (${commissionDoc.number})` : "Mundoria commission",
                }
              : { amountPence: -commission, label: "Promotion funded by Mundoria (your pay is never reduced)" },
          ]
        : pay.map((item) => ({ amountPence: item.amount, label: kindLabel[item.kind] ?? item.kind }));
      const doc = await issue(admin, {
        bookingId,
        cleanerId,
        docType: "settlement",
        relatedId: invoice.id,
        snapshot: {
          details: [
            ["Statement date", ukDay(now.toISOString())],
            ["Booking reference", bookingRef],
            ["Visit", `${ukDay(booking.scheduled_date as string)} at ${String(booking.scheduled_start_time).slice(0, 5)}`],
            ["Customer invoice", invoice.number],
          ],
          lines: settlementLines,
          meta: { bookingRef, kind: "settlement", supplyModel: settings.supply_model, vatActive: false, vatRatePercent: settings.vat_rate_percent },
          notes: [
            "Paid to your bank through Stripe in your next payout. The payout date and reference are shown above once it has been sent.",
            "Tips are paid to you in full and appear in your earnings, not on this statement.",
            "You are self-employed: keep this statement for your tax records.",
          ],
          parties: [{ heading: "From", lines: mundoriaLines(settings, false) }, toCleaner],
          title: "Settlement statement",
          totals: [{ amountPence: earnings, label: "Your earnings for this booking", strong: true }],
        },
        sourceRef: `settlement:${bookingId}:${cleanerId}`,
        totalPence: earnings,
        vatPence: 0,
      });
      issued.push(doc);
    }
  }
  return { issued, skipped: undefined, totalCommission };
}

/** A late-cancellation fee: Mundoria's own charge (it keeps the whole fee). */
export async function issueCancellationInvoice(charge: Stripe.Charge, settingsIn?: DocumentSettings) {
  const bookingId = charge.metadata?.booking_id;
  if (!bookingId || charge.metadata?.cancellation_fee !== "true" || charge.status !== "succeeded") return null;
  const admin = createAdminClient();
  const sourceRef = `invoice:charge:${charge.id}`;
  const found = await existingRefs(admin, [sourceRef]);
  if (found.get(sourceRef)) return null;
  const settings = settingsIn ?? (await getDocumentSettings());
  const chargedAt = new Date(charge.created * 1000);
  if (londonDate(chargedAt) < settings.documents_from) return null;
  const { data: booking } = await admin
    .from("bookings")
    .select("id,customer_id,scheduled_date,service_type,is_recurring,customer:profiles!bookings_customer_id_fkey(full_name,email)")
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking) return null;
  const customer = one(booking.customer) as { email?: string | null; full_name?: string | null } | null;
  const now = new Date();
  const vatOn = vatActive(settings, now);
  const vat = vatOn ? vatInside(charge.amount, settings.vat_rate_percent) : 0;
  const bookingRef = ref(bookingId);
  return issue(admin, {
    bookingId,
    customerId: booking.customer_id as string,
    docType: "invoice",
    snapshot: {
      details: [
        ["Invoice date", ukDay(now.toISOString())],
        ["Booking reference", bookingRef],
        ["Cancelled visit", ukDay(booking.scheduled_date as string)],
        ["Paid", `${ukDay(chargedAt.toISOString())} by card`],
      ],
      lines: [{ amountPence: charge.amount, label: `Late cancellation fee: ${bookingServiceName(booking)}` }],
      meta: {
        bookingRef,
        kind: "cancellation_fee",
        stripeChargeId: charge.id,
        supplyModel: settings.supply_model,
        vatActive: vatOn,
        vatRatePercent: settings.vat_rate_percent,
      },
      notes: [
        `Charged by ${settings.company_name} under the cancellation terms you agreed when booking.`,
        vat ? "" : "No VAT is charged.",
        "This invoice is also your receipt: the total has been paid in full.",
      ].filter(Boolean),
      parties: [
        { heading: "From", lines: mundoriaLines(settings, vatOn) },
        { heading: "Billed to", lines: [customer?.full_name ?? "Customer", customer?.email ?? ""].filter(Boolean) },
      ],
      title: "Invoice",
      totals: [
        { amountPence: charge.amount, label: "Total", strong: true },
        ...(vat ? [{ amountPence: vat, label: `Includes VAT at ${settings.vat_rate_percent}%` }] : []),
        { amountPence: charge.amount, label: "Paid" },
      ],
    },
    sourceRef,
    totalPence: charge.amount,
    vatPence: vat,
  });
}

/** A credit note for money refunded against an invoice we issued. */
export async function issueCreditNote(refund: Stripe.Refund, settingsIn?: DocumentSettings) {
  if (refund.status !== "succeeded" || !refund.amount) return null;
  const admin = createAdminClient();
  const sourceRef = `credit:${refund.id}`;
  const found = await existingRefs(admin, [sourceRef]);
  if (found.get(sourceRef)) return null;
  const stripe = getStripe();
  const chargeId = typeof refund.charge === "string" ? refund.charge : refund.charge?.id;
  if (!chargeId) return null;
  const charge = typeof refund.charge === "object" && refund.charge ? refund.charge : await stripe.charges.retrieve(chargeId);
  const bookingId = charge.metadata?.booking_id;
  if (!bookingId || charge.metadata?.kind === "tip") return null;

  // A refund of a cancellation fee credits that fee's invoice; anything
  // else on the booking credits the booking's invoice.
  const invoiceRef = charge.metadata?.cancellation_fee === "true" ? `invoice:charge:${charge.id}` : `invoice:booking:${bookingId}`;
  const invoices = await existingRefs(admin, [invoiceRef]);
  const invoice = invoices.get(invoiceRef);
  if (!invoice) return null;

  const settings = settingsIn ?? (await getDocumentSettings());
  const vat = invoice.vat_pence && invoice.total_pence ? Math.round((invoice.vat_pence * refund.amount) / invoice.total_pence) : 0;
  const bookingRef = ref(bookingId);
  const now = new Date();
  const refundedAt = new Date(refund.created * 1000);
  return issue(admin, {
    bookingId,
    customerId: invoice.customer_id,
    docType: "credit_note",
    relatedId: invoice.id,
    snapshot: {
      details: [
        ["Credit note date", ukDay(now.toISOString())],
        ["Credits invoice", invoice.number],
        ["Booking reference", bookingRef],
        ["Refunded", `${ukDay(refundedAt.toISOString())} to the card used`],
      ],
      lines: [{ amountPence: -refund.amount, label: `Refund against invoice ${invoice.number}` }],
      meta: {
        bookingRef,
        kind: "refund",
        stripeRefundId: refund.id,
        supplyModel: invoice.snapshot.meta.supplyModel,
        vatActive: Boolean(vat),
        vatRatePercent: invoice.snapshot.meta.vatRatePercent,
      },
      notes: [
        "This credit note reduces the invoice above by the amount refunded.",
        "Refunds usually reach your account within 5 to 10 working days.",
        `Questions? Email ${settings.support_email} quoting booking ${bookingRef}.`,
      ],
      parties: invoice.snapshot.parties,
      subtitle: invoice.snapshot.subtitle,
      title: "Credit note",
      totals: [
        { amountPence: -refund.amount, label: "Total credited", strong: true },
        ...(vat ? [{ amountPence: -vat, label: `Includes VAT at ${invoice.snapshot.meta.vatRatePercent}%` }] : []),
      ],
    },
    sourceRef,
    totalPence: -refund.amount,
    vatPence: -vat,
  });
}

/** Credit notes for every refund on a booking's visit payment. */
export async function issueCreditNotesForBooking(bookingId: string) {
  const admin = createAdminClient();
  const { data: booking } = await admin.from("bookings").select("stripe_payment_intent_id").eq("id", bookingId).maybeSingle();
  if (!booking?.stripe_payment_intent_id) return [];
  const refunds = await getStripe().refunds.list({ limit: 100, payment_intent: booking.stripe_payment_intent_id });
  const out: FinancialDocument[] = [];
  for (const refund of refunds.data) {
    const doc = await issueCreditNote(refund);
    if (doc) out.push(doc);
  }
  return out;
}

/**
 * Catch-up: issue every document that's due and missing, from the
 * documents start date (bookings) and the last 40 days of Stripe
 * (cancellation fees and refunds). Runs daily and from Finance.
 */
export async function sweepFinancialDocuments({ lookbackDays = 40 }: { lookbackDays?: number } = {}) {
  const admin = createAdminClient();
  const settings = await getDocumentSettings();
  const counts = { cancellation: 0, credit: 0, errors: [] as string[], visit: 0 };

  const { data: bookings } = await admin
    .from("bookings")
    .select("id")
    .or(`payment_captured_at.gte.${settings.documents_from},payment_status.eq.released`)
    .limit(2000);
  for (const row of bookings ?? []) {
    try {
      const result = await issueBookingDocuments(row.id as string, settings);
      counts.visit += result.issued.length;
    } catch (error) {
      counts.errors.push(`${ref(row.id as string)}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const since = Math.max(
    Date.parse(`${settings.documents_from}T00:00:00Z`),
    Date.now() - lookbackDays * 864e5,
  );
  const stripe = getStripe();
  for await (const charge of stripe.charges.list({ created: { gte: Math.floor(since / 1000) }, limit: 100 }) as AsyncIterable<Stripe.Charge>) {
    if (charge.metadata?.cancellation_fee !== "true") continue;
    try {
      if (await issueCancellationInvoice(charge, settings)) counts.cancellation += 1;
    } catch (error) {
      counts.errors.push(`${charge.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for await (const refund of stripe.refunds.list({ created: { gte: Math.floor(since / 1000) }, limit: 100 }) as AsyncIterable<Stripe.Refund>) {
    try {
      if (await issueCreditNote(refund, settings)) counts.credit += 1;
    } catch (error) {
      counts.errors.push(`${refund.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return counts;
}
