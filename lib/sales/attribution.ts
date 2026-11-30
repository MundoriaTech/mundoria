import { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

/** A rep's contact counts towards a booking made within this many days. */
export const SALES_CREDIT_DAYS = 14;

export type SalesReason = "prepared_booking" | "created_account" | "lead_contact" | "call_desk";

export const SALES_REASON_LABELS: Record<SalesReason, string> = {
  call_desk: "Handled their call request",
  created_account: "Created their account",
  lead_contact: "Worked their lead",
  prepared_booking: "Prepared the booking",
};

type Touch = { at: string; reason: SalesReason; repId: string };

function last10(phone: string | null | undefined) {
  const digits = String(phone ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
}

/**
 * Who, if anyone, should get the credit for a customer's booking: the rep
 * with the most recent contact in the 14 days before it was made. Contacts
 * are a booking they prepared, the account they created, their actions on
 * the customer's lead, or handling their call desk request.
 */
export async function findSalesCredit(
  admin: Admin,
  input: { bookedAt: string; customerId: string },
): Promise<Touch | null> {
  const bookedAt = new Date(input.bookedAt).getTime();
  const since = new Date(bookedAt - SALES_CREDIT_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const until = new Date(bookedAt + 60 * 1000).toISOString();

  const { data: profile } = await admin
    .from("profiles")
    .select("email,phone,created_at,created_by_admin")
    .eq("id", input.customerId)
    .maybeSingle();
  const email = String(profile?.email ?? "").trim().toLowerCase();
  const phoneKey = last10(profile?.phone as string | null);

  const touches: Touch[] = [];

  // 1. A booking a rep prepared for them.
  const { data: prepared } = await admin
    .from("booking_drafts")
    .select("prepared_by,prepared_at")
    .eq("user_id", input.customerId)
    .not("prepared_by", "is", null)
    .gte("prepared_at", since)
    .lte("prepared_at", until);
  for (const row of prepared ?? []) {
    touches.push({ at: row.prepared_at as string, reason: "prepared_booking", repId: row.prepared_by as string });
  }

  // 2. A rep created their account.
  if (profile?.created_by_admin && profile.created_at >= since && profile.created_at <= until) {
    touches.push({ at: profile.created_at as string, reason: "created_account", repId: profile.created_by_admin as string });
  }

  // 3. A rep acted on their lead (Leads page: notes, messages, calls, status).
  const leadFilters = [`profile_id.eq.${input.customerId}`, ...(email ? [`email.eq.${email}`] : [])];
  const { data: leads } = await admin.from("leads").select("id").or(leadFilters.join(","));
  const leadIds = (leads ?? []).map((row) => row.id as string);
  if (leadIds.length) {
    const { data: events } = await admin
      .from("lead_events")
      .select("actor_id,created_at")
      .in("lead_id", leadIds)
      .not("actor_id", "is", null)
      .gte("created_at", since)
      .lte("created_at", until);
    for (const row of events ?? []) {
      touches.push({ at: row.created_at as string, reason: "lead_contact", repId: row.actor_id as string });
    }
  }

  // 4. A rep handled their call desk request.
  if (email || phoneKey) {
    // Who changed the call or outcome (recorded from 30 Nov 2026), or wrote
    // the call notes (recorded earlier too).
    const { data: calls } = await admin
      .from("callback_leads")
      .select("handled_by,handled_at,notes_updated_by,notes_updated_at,email,phone")
      .or(
        `and(handled_at.gte.${since},handled_at.lte.${until}),and(notes_updated_at.gte.${since},notes_updated_at.lte.${until})`,
      )
      .limit(500);
    for (const row of calls ?? []) {
      const sameEmail = email && String(row.email ?? "").trim().toLowerCase() === email;
      const samePhone = phoneKey && last10(row.phone as string | null) === phoneKey;
      if (!sameEmail && !samePhone) continue;
      for (const [repId, at] of [
        [row.handled_by, row.handled_at],
        [row.notes_updated_by, row.notes_updated_at],
      ] as const) {
        if (repId && at && at >= since && at <= until) {
          touches.push({ at: at as string, reason: "call_desk", repId: repId as string });
        }
      }
    }
  }

  if (!touches.length) return null;
  // Only admins (reps) get credit, never the customer acting on their own lead.
  const repIds = Array.from(new Set(touches.map((touch) => touch.repId)));
  const { data: reps } = await admin.from("profiles").select("id").in("id", repIds).eq("role", "admin");
  const isRep = new Set((reps ?? []).map((row) => row.id as string));
  const valid = touches.filter((touch) => isRep.has(touch.repId));
  if (!valid.length) return null;
  return valid.sort((a, b) => b.at.localeCompare(a.at))[0];
}

/**
 * Stamp a booking with how it was won. Repeat visits are left alone: they
 * take the first booking's credit (see effectiveSales). Never throws.
 */
export async function attributeBooking(bookingId: string, options: { overwrite?: boolean } = {}) {
  try {
    const admin = createAdminClient();
    const { data: booking } = await admin
      .from("bookings")
      .select("id,customer_id,created_at,parent_booking_id,sales_channel")
      .eq("id", bookingId)
      .maybeSingle();
    if (!booking || booking.parent_booking_id) return null;
    if (booking.sales_channel && !options.overwrite) return booking.sales_channel as string;
    const credit = await findSalesCredit(admin, {
      bookedAt: booking.created_at as string,
      customerId: booking.customer_id as string,
    });
    await admin
      .from("bookings")
      .update({
        sales_attributed_at: new Date().toISOString(),
        sales_channel: credit ? "rep_assisted" : "self_serve",
        sales_reason: credit?.reason ?? null,
        sales_rep_id: credit?.repId ?? null,
      })
      .eq("id", booking.id);
    return credit ? "rep_assisted" : "self_serve";
  } catch (error) {
    console.error("[sales] couldn't attribute booking", bookingId, error);
    return null;
  }
}
