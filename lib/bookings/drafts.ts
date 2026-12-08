import { createAdminClient } from "@/lib/supabase/admin";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { alertAdmins } from "@/lib/notifications/admin";
import { outreachEnabled } from "@/lib/outreach/config";
import type { BookingDraft } from "@/types/customer";
import { randomBytes } from "crypto";
import { preservePreparedSchedule } from "@/lib/bookings/prepared-booking";

const FIRST_REMINDER_AFTER_MS = 45 * 60 * 1000;
const SECOND_REMINDER_AFTER_MS = 24 * 60 * 60 * 1000;
const DRAFT_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_REMINDERS = 2;

export function normalizeBookingLeadEmail(email: string) {
  return email.trim().toLowerCase();
}

export function isValidBookingLeadEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeBookingLeadEmail(email));
}

export function newBookingDraftResumeToken() {
  return randomBytes(24).toString("hex");
}

function appUrl() {
  return process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
}

export function bookingDraftResumeUrl(token: string) {
  return `${appUrl()}/booking/new?draft=${encodeURIComponent(token)}`;
}

export type BookingDraftRow = {
  id: string;
  resume_token: string;
  email: string;
  user_id: string | null;
  /** Set when an admin prepared this booking for the customer. */
  prepared_by?: string | null;
  draft: BookingDraft | Record<string, unknown>;
  current_step: string | null;
  completed_at: string | null;
  completed_booking_id: string | null;
  reminder_count: number;
  last_reminded_at: string | null;
  updated_at: string;
  created_at: string;
};

export async function upsertBookingDraftLead(input: {
  currentStep?: string | null;
  draft: Partial<BookingDraft>;
  email: string;
  marketingOptIn?: boolean;
  resumeToken?: string | null;
  userId?: string | null;
}) {
  const email = normalizeBookingLeadEmail(input.email);
  if (!isValidBookingLeadEmail(email)) {
    throw new Error("Enter a valid email address.");
  }

  const admin = createAdminClient();
  const now = new Date().toISOString();
  let resumeToken = input.resumeToken?.trim() || null;

  if (resumeToken) {
    const { data: existing } = await admin
      .from("booking_drafts")
      .select("id,completed_at,resume_token,user_id,email,prepared_by,draft")
      .eq("resume_token", resumeToken)
      .maybeSingle();
    if (existing && !existing.completed_at) {
      if (existing.user_id && input.userId && existing.user_id !== input.userId) {
        throw new Error("Sign in with the customer account this booking was prepared for.");
      }
      let query = admin
        .from("booking_drafts")
        .update({
          current_step: input.currentStep ?? null,
          draft: preservePreparedSchedule(input.draft, existing),
          email: existing.prepared_by ? existing.email : email,
          // Only change the marketing choice when we actually know it.
          ...(input.marketingOptIn === undefined ? {} : { marketing_opt_in: input.marketingOptIn }),
          updated_at: now,
          ...(input.userId ? { user_id: input.userId } : {}),
        })
        .eq("id", existing.id)
        .is("completed_at", null);
      // Do not reassign a draft if another request claimed it meanwhile.
      query = existing.user_id
        ? query.eq("user_id", existing.user_id)
        : query.is("user_id", null);
      const { data, error } = await query
        .select("id,resume_token")
        .single();
      if (error) throw new Error(error.message);
      return data;
    }
  }

  resumeToken = newBookingDraftResumeToken();
  const { data, error } = await admin
    .from("booking_drafts")
    .insert({
      current_step: input.currentStep ?? null,
      draft: preservePreparedSchedule(input.draft),
      email,
      marketing_opt_in: Boolean(input.marketingOptIn),
      resume_token: resumeToken,
      updated_at: now,
      user_id: input.userId ?? null,
    })
    .select("id,resume_token")
    .single();
  if (error) throw new Error(error.message);
  return data;
}

export async function getBookingDraftByToken(token: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("booking_drafts")
    .select(
      "id,resume_token,email,user_id,prepared_by,draft,current_step,completed_at,completed_booking_id,reminder_count,last_reminded_at,updated_at,created_at",
    )
    .eq("resume_token", token)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as BookingDraftRow | null;
}

export async function claimBookingDraftForUser(
  token: string,
  userId: string,
) {
  const admin = createAdminClient();
  const row = await getBookingDraftByToken(token);
  if (!row || row.completed_at || (row.user_id && row.user_id !== userId)) return null;
  if (row.user_id === userId) return row;
  const { data, error } = await admin
    .from("booking_drafts")
    .update({
      updated_at: new Date().toISOString(),
      user_id: userId,
    })
    .eq("resume_token", token)
    .is("user_id", null)
    .is("completed_at", null)
    .select("id,resume_token,email")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function completeBookingDraft(input: {
  bookingId: string;
  resumeToken?: string | null;
  userId: string;
}) {
  const admin = createAdminClient();
  const { data: booking, error: bookingError } = await admin
    .from("bookings")
    .select("id")
    .eq("id", input.bookingId)
    .eq("customer_id", input.userId)
    .maybeSingle();
  if (bookingError) throw new Error(bookingError.message);
  if (!booking) throw new Error("Booking not found for this customer.");
  const now = new Date().toISOString();
  if (input.resumeToken) {
    const { error } = await admin
      .from("booking_drafts")
      .update({
        completed_at: now,
        completed_booking_id: input.bookingId,
        updated_at: now,
      })
      .eq("resume_token", input.resumeToken)
      .eq("user_id", input.userId)
      .is("completed_at", null);
    if (error) throw new Error(error.message);
  }
  if (input.userId) {
    // Their other open attempts close, but only the draft above becomes this
    // booking: a draft a rep prepared mustn't claim a booking made another way.
    await admin
      .from("booking_drafts")
      .update({
        completed_at: now,
        updated_at: now,
      })
      .eq("user_id", input.userId)
      .is("completed_at", null);
  }
}

export async function processAbandonedBookingReminders(limit = 40) {
  const admin = createAdminClient();
  const now = Date.now();
  const cutoff = new Date(now - DRAFT_TTL_MS).toISOString();
  const firstDue = new Date(now - FIRST_REMINDER_AFTER_MS).toISOString();
  const secondDue = new Date(now - SECOND_REMINDER_AFTER_MS).toISOString();

  // Expire very old open drafts (no email).
  await admin
    .from("booking_drafts")
    .update({
      completed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .is("completed_at", null)
    .lt("updated_at", cutoff);

  // With lead automation on, the "Unfinished booking" journey (lib/outreach)
  // sends these follow-ups instead, so customers never get both.
  if (outreachEnabled()) return { scanned: 0, sent: 0 };

  // reminders_opted_out_at arrives with its migration; until that has run,
  // fall back to the older column list so reminders never break.
  type Candidate = {
    draft: unknown;
    email: string;
    id: string;
    last_reminded_at: string | null;
    reminder_count: number;
    reminders_opted_out_at?: string | null;
    resume_token: string;
    updated_at: string;
  };
  const candidateQuery = (columns: string) =>
    admin
      .from("booking_drafts")
      .select(columns)
      .is("prepared_by", null)
      .is("completed_at", null)
      .lt("reminder_count", MAX_REMINDERS)
      .order("updated_at", { ascending: true })
      .limit(limit * 3);
  let { data: candidateData } = await candidateQuery(
    "id,resume_token,email,draft,reminder_count,last_reminded_at,reminders_opted_out_at,updated_at",
  );
  if (!candidateData) {
    ({ data: candidateData } = await candidateQuery(
      "id,resume_token,email,draft,reminder_count,last_reminded_at,updated_at",
    ));
  }
  const candidates = candidateData as Candidate[] | null;

  // One reminder per person: only their most recently started open draft (including
  // one an admin prepared, which already sent its own email) is reminded.
  // Older attempts are closed quietly so they never send later.
  const emails = Array.from(
    new Set((candidates ?? []).map((row) => String(row.email ?? "").toLowerCase()).filter(Boolean)),
  );
  const newestByEmail = new Map<string, string>();
  if (emails.length) {
    const { data: open } = await admin
      .from("booking_drafts")
      .select("id,email,created_at")
      .is("completed_at", null)
      .in("email", emails)
      // Newest attempt by when it was started: sending a reminder touches
      // updated_at, which must not make an old attempt look newest.
      .order("created_at", { ascending: false });
    for (const draft of open ?? []) {
      const key = String(draft.email ?? "").toLowerCase();
      if (!newestByEmail.has(key)) newestByEmail.set(key, draft.id as string);
    }
  }

  let sent = 0;
  let scanned = 0;

  for (const row of candidates ?? []) {
    scanned += 1;
    const newest = newestByEmail.get(String(row.email ?? "").toLowerCase());
    if (newest && newest !== row.id) {
      await admin
        .from("booking_drafts")
        .update({ completed_at: new Date().toISOString() })
        .eq("id", row.id)
        .is("completed_at", null);
      continue;
    }
    const reminderCount = Number(row.reminder_count ?? 0);
    const updatedAt = new Date(row.updated_at).getTime();
    const lastReminded = row.last_reminded_at
      ? new Date(row.last_reminded_at).getTime()
      : 0;

    const dueFirst =
      reminderCount === 0 && updatedAt <= now - FIRST_REMINDER_AFTER_MS;
    const dueSecond =
      reminderCount === 1 &&
      lastReminded > 0 &&
      lastReminded <= now - SECOND_REMINDER_AFTER_MS;

    if (!dueFirst && !dueSecond) continue;
    // Guard: never remind if they were just updated after firstDue window math
    if (reminderCount === 0 && row.updated_at > firstDue) continue;
    if (reminderCount === 1 && (row.last_reminded_at ?? "") > secondDue) {
      continue;
    }

    // They asked us to stop (one-click unsubscribe in an earlier reminder).
    if (row.reminders_opted_out_at) continue;

    const draft = (row.draft ?? {}) as Partial<BookingDraft>;
    const resumeUrl = bookingDraftResumeUrl(row.resume_token);
    const ok = await sendBrandedEmail({
      data: {
        appUrl: appUrl(),
        bookingUrl: resumeUrl,
        resumeUrl,
        unsubscribeUrl: `${appUrl()}/api/unsubscribe/booking?token=${encodeURIComponent(row.resume_token)}`,
        scheduledDate: draft.scheduledDate,
        scheduledTime: draft.scheduledTime
          ? String(draft.scheduledTime).slice(0, 5)
          : undefined,
        serviceName: draft.serviceType
          ? String(draft.serviceType).replaceAll("_", " ")
          : undefined,
      },
      template: "customer.booking_incomplete",
      to: row.email,
    });

    if (!ok) continue;

    if (reminderCount === 0) {
      await alertAdmins(
        "booking_draft.abandoned",
        `${row.email} didn’t finish booking`,
        `${row.email} started a booking and left before paying. We have sent them a reminder to finish.`,
        {
          actionUrl: `${appUrl()}/admin/abandoned-bookings`,
          email: row.email,
          resumeUrl,
        },
      );
    }

    await admin
      .from("booking_drafts")
      .update({
        last_reminded_at: new Date().toISOString(),
        reminder_count: reminderCount + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("id", row.id);

    sent += 1;
    if (sent >= limit) break;
  }

  return { scanned, sent };
}
