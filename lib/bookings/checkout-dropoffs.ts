import type Stripe from "stripe";

import { alertAdmins } from "@/lib/notifications/admin";
import { formatMoney, serviceDefinition } from "@/lib/customer/services";
import { getStripe } from "@/lib/stripe/server";
import { createAdminClient } from "@/lib/supabase/admin";

/** Give the customer this long to finish before telling the team. */
const GRACE_MS = 15 * 60 * 1000;
/** Only look back this far (older ones are someone else's job by now). */
const LOOKBACK_MS = 24 * 60 * 60 * 1000;

type Reason = "bank_approval" | "card_declined" | "no_booking";

const REASON_TEXT: Record<Reason, { next: string; title: string }> = {
  bank_approval: {
    next: "Their bank asked them to approve the card and they didn't finish. Nothing was charged. Ask them to try again and approve it in their banking app.",
    title: "A customer didn't finish their bank's card approval",
  },
  card_declined: {
    next: "Their card was declined. Nothing was charged. Ask them to try another card.",
    title: "A customer's card was declined at checkout",
  },
  no_booking: {
    next: "Their card was saved but the booking wasn't created. Nothing was charged. Check the checkout or ask them to book again.",
    title: "A customer's card was saved but no booking was made",
  },
};

function reasonFor(intent: Stripe.SetupIntent): Reason | null {
  if (intent.status === "requires_action") return "bank_approval";
  if (intent.status === "requires_payment_method" && intent.last_setup_error) return "card_declined";
  if (intent.status === "succeeded") return "no_booking";
  return null;
}

/**
 * Cron: alert admins about checkouts that stalled at the card step, found
 * from Stripe so it also catches customers who simply closed the page.
 * Each customer and visit time is alerted once.
 */
export async function alertCheckoutDropoffs(options: { dryRun?: boolean } = {}) {
  const admin = createAdminClient();
  const stripe = getStripe();
  const now = Date.now();
  const intents: Stripe.SetupIntent[] = [];
  for await (const intent of stripe.setupIntents.list({
    created: {
      gte: Math.floor((now - LOOKBACK_MS) / 1000),
      lte: Math.floor((now - GRACE_MS) / 1000),
    },
    limit: 100,
  })) {
    intents.push(intent);
    if (intents.length >= 300) break;
  }

  let alerted = 0;
  const found: Array<{ key: string; reason: Reason }> = [];
  for (const intent of intents) {
    const meta = intent.metadata ?? {};
    const userId = meta.supabase_user_id;
    // Booking checkouts only (they carry the visit details).
    if (!userId || !meta.service_type || !meta.scheduled_date) continue;
    const reason = reasonFor(intent);
    if (!reason) continue;

    // Booked after all (another try, or another card)? Then nothing to do.
    const { count } = await admin
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("customer_id", userId)
      .gte("created_at", new Date((intent.created - 60) * 1000).toISOString());
    if (count) continue;

    const key = `${userId}:${meta.scheduled_date}:${meta.scheduled_time ?? ""}`;
    if (options.dryRun) {
      found.push({ key, reason });
      continue;
    }
    const { data: claimed } = await admin
      .from("checkout_dropoff_alerts")
      .upsert({ dropoff_key: key, reason, setup_intent_id: intent.id, user_id: userId }, {
        ignoreDuplicates: true,
        onConflict: "dropoff_key",
      })
      .select("dropoff_key");
    if (!claimed?.length) continue;

    const { data: person } = await admin
      .from("profiles")
      .select("full_name,email,phone")
      .eq("id", userId)
      .maybeSingle();
    let service = String(meta.service_type).replaceAll("_", " ");
    try {
      service = serviceDefinition(meta.service_type as never).label;
    } catch {
      // Unknown service: keep the raw value.
    }
    const amount = Number(meta.amount_pence ?? 0);
    const when = new Date(`${meta.scheduled_date}T12:00:00Z`).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      weekday: "short",
    });
    const text = REASON_TEXT[reason];
    const contact = [person?.email, person?.phone].filter(Boolean).join(", ");
    await alertAdmins(
      "checkout_dropoff",
      text.title,
      `${person?.full_name ?? "A customer"}${contact ? ` (${contact})` : ""}: ${service} on ${when}${
        meta.scheduled_time ? ` at ${meta.scheduled_time}` : ""
      }${amount ? `, ${formatMoney(amount)}` : ""}. ${text.next}${
        intent.last_setup_error?.message ? ` Bank's reason: ${intent.last_setup_error.message}` : ""
      }`,
      { customer_id: userId, reason },
    ).catch(() => undefined);
    alerted += 1;
  }
  return { alerted, checked: intents.length, ...(options.dryRun ? { found } : {}) };
}
