import * as Sentry from "@sentry/nextjs";

import { bookingServiceName } from "@/lib/customer/services";
import { claimLifecycleEmail, settleLifecycleEmail } from "@/lib/email/delivery-guard";
import { LIFECYCLE_EMAILS, lifecycleCopy } from "@/lib/email/lifecycle-library";
import {
  cleanerActionsDue,
  customerMessageDue,
  DAY_MS,
  lifecycleEmailEnabled,
  outstandingSteps,
  ukToday,
  type CleanerAction,
  type CustomerBooking,
} from "@/lib/email/lifecycle-rules";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { requiresSpecialistAssessment } from "@/lib/matching/specialist-assessment";
import { alertAdmins } from "@/lib/notifications/admin";
import { sendLeadEmail } from "@/lib/outreach/channels";
import { appUrl, outreachEnabled, withinSendingHours } from "@/lib/outreach/config";
import { getLead } from "@/lib/outreach/leads";
import { createAdminClient } from "@/lib/supabase/admin";
import { internalAccount } from "@/lib/zoho/crm-snapshot";

/**
 * Scheduled lifecycle emails (customer 21, 22, 24; cleaner 03, 04, 05, 11, 22
 * and the day-10 recruitment alert). Runs on the run-outreach heartbeat.
 * Nothing sends unless the message id is listed in LIFECYCLE_EMAILS on
 * production. Every send claims a unique key in lifecycle_email_deliveries
 * first, so overlapping runs never double-send.
 */

export type PlannedEmail = { id: string; key: string; to: string; note?: string };
type Summary = { deferred?: boolean; planned: PlannedEmail[]; sent: number; skipped: Record<string, number> };

const MAX_SENDS_PER_RUN = 25;
const MARKETING_GAP_MS = 7 * DAY_MS;

export function recruitmentContactEmail() {
  return process.env.RECRUITMENT_CONTACT_EMAIL?.trim() || "hello@mundoria.co.uk";
}

const iso = (ms: number) => new Date(ms).toISOString();
const dateMinus = (today: string, days: number) => iso(Date.parse(`${today}T00:00:00Z`) - days * DAY_MS).slice(0, 10);
const firstName = (name: string | null | undefined) => (name ?? "").trim().split(/\s+/)[0] || "";
const preview = (id: string) => LIFECYCLE_EMAILS.find((m) => m.id === id)?.preview ?? "";

export async function runLifecycleSchedule(options: { dryRun?: boolean; now?: Date } = {}): Promise<Summary> {
  const dryRun = options.dryRun ?? false;
  const now = options.now ?? new Date();
  const summary: Summary = { planned: [], sent: 0, skipped: {} };
  if (!dryRun) {
    const anyOn = (process.env.LIFECYCLE_EMAILS ?? "").trim() && process.env.VERCEL_ENV === "production";
    if (!anyOn) return summary;
    if (!withinSendingHours(now)) return { ...summary, deferred: true };
  }
  const skip = (reason: string) => { summary.skipped[reason] = (summary.skipped[reason] ?? 0) + 1; };
  await customerEmails(now, dryRun, summary, skip);
  await cleanerEmails(now, dryRun, summary, skip);
  return summary;
}

/* -------------------------------------------------------------- customers */

async function customerEmails(now: Date, dryRun: boolean, summary: Summary, skip: (r: string) => void) {
  // Customer marketing follows the master outreach switch.
  if (!dryRun && !outreachEnabled()) return;
  const db = createAdminClient();
  const today = ukToday(now);
  const { data: anchors, error } = await db
    .from("bookings")
    .select("customer_id")
    .eq("status", "completed")
    .gte("scheduled_date", dateMinus(today, 96))
    .lte("scheduled_date", dateMinus(today, 14));
  if (error) throw new Error(`LIFECYCLE_BOOKINGS_UNAVAILABLE ${error.code}`);
  const ids = Array.from(new Set((anchors ?? []).map((row) => row.customer_id as string).filter(Boolean)));
  if (!ids.length) return;

  const [bookings, profiles, leads, disputes, cases, conversations, prior24] = await Promise.all([
    db.from("bookings").select("id,customer_id,status,is_recurring,scheduled_date,created_at").in("customer_id", ids),
    db.from("profiles").select("id,email,role,closed_at,restricted_at").in("id", ids),
    db.from("leads").select("id,profile_id,email,do_not_contact,status,automation_paused,needs_human").in("profile_id", ids),
    db.from("disputes").select("booking:bookings!inner(customer_id)").in("status", ["open", "under_review"]).in("booking.customer_id", ids),
    db.from("support_cases").select("customer_id").in("status", ["open", "pending_customer", "pending_internal"]).in("customer_id", ids),
    db.from("support_conversations").select("user_id").eq("status", "open").in("user_id", ids),
    db.from("lifecycle_email_deliveries").select("event_key").like("event_key", "lifecycle:customer.24:%").gte("created_at", iso(now.getTime() - 180 * DAY_MS)),
  ]);
  for (const result of [bookings, profiles, leads, disputes, cases, conversations, prior24]) {
    if (result.error) throw new Error(`LIFECYCLE_SOURCE_UNAVAILABLE ${result.error.code}`);
  }
  const leadIds = (leads.data ?? []).map((lead) => lead.id as string);
  const [consents, enrollments, touches] = leadIds.length
    ? await Promise.all([
        db.from("lead_consents").select("lead_id,granted,basis,captured_at").eq("channel", "email").in("lead_id", leadIds).order("captured_at", { ascending: false }),
        db.from("outreach_enrollments").select("lead_id").eq("status", "active").in("lead_id", leadIds),
        db.from("outreach_messages").select("lead_id").eq("direction", "outbound").eq("status", "sent").eq("ai_generated", false).gte("created_at", iso(now.getTime() - MARKETING_GAP_MS)).in("lead_id", leadIds),
      ])
    : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
  for (const result of [consents, enrollments, touches]) {
    if (result.error) throw new Error(`LIFECYCLE_SOURCE_UNAVAILABLE ${result.error.code}`);
  }

  const latestConsent = new Map<string, { basis: string; granted: boolean }>();
  for (const row of consents.data ?? []) if (!latestConsent.has(row.lead_id as string)) latestConsent.set(row.lead_id as string, { basis: row.basis as string, granted: Boolean(row.granted) });
  const busyLeads = new Set([...(enrollments.data ?? []), ...(touches.data ?? [])].map((row) => row.lead_id as string));
  const troubled = new Set<string>([
    ...(disputes.data ?? []).map((row) => { const b = row.booking as unknown as { customer_id: string } | { customer_id: string }[]; return (Array.isArray(b) ? b[0] : b)?.customer_id; }),
    ...(cases.data ?? []).map((row) => row.customer_id as string),
    ...(conversations.data ?? []).map((row) => row.user_id as string),
  ]);
  const recently24 = new Set((prior24.data ?? []).map((row) => String(row.event_key).split(":")[2]));

  for (const profile of profiles.data ?? []) {
    if (summary.sent >= MAX_SENDS_PER_RUN) return;
    const due = customerMessageDue(((bookings.data ?? []) as (CustomerBooking & { customer_id: string })[]).filter((b) => b.customer_id === profile.id), today);
    if (!due) continue;
    const key = `lifecycle:${due.id}:${profile.id}:${due.anchorId}`;
    const lead = (leads.data ?? []).find((row) => row.profile_id === profile.id);
    const consent = lead ? latestConsent.get(lead.id as string) : undefined;
    const reason =
      profile.role !== "customer" || profile.closed_at || profile.restricted_at ? "account_not_eligible"
      : !profile.email || internalAccount(profile.email as string) ? "internal_or_no_email"
      : !lead || lead.do_not_contact || lead.status === "unsubscribed" || lead.automation_paused || lead.needs_human ? "lead_not_contactable"
      : !consent?.granted || consent.basis !== "opt_in" ? "no_marketing_opt_in"
      : troubled.has(profile.id as string) ? "open_dispute_or_support"
      : busyLeads.has(lead.id as string) ? "other_follow_up_or_weekly_limit"
      : due.id === "customer.24" && recently24.has(profile.id as string) ? "inactive_email_within_6_months"
      : null;
    if (reason) { skip(`${due.id}:${reason}`); continue; }
    summary.planned.push({ id: due.id, key, to: profile.email as string });
    if (dryRun || !lifecycleEmailEnabled(due.id)) continue;

    const url = due.id === "customer.24" ? `${appUrl()}/dashboard` : `${appUrl()}/booking/new?utm_source=lifecycle&utm_campaign=${due.id.replace(".", "-")}`;
    const copy = lifecycleCopy(due.id, {}, url);
    if (!(await claim(key))) { skip(`${due.id}:already_claimed`); continue; }
    try {
      const fresh = await getLead(lead!.id as string);
      const result = fresh ? await sendLeadEmail(fresh, copy, { eventKey: `${key}:send` }) : { ok: false };
      await settleLifecycleEmail(key, result.ok ? "sent" : "failed", "messageId" in result ? result.messageId : undefined);
      if (result.ok) summary.sent += 1; else skip(`${due.id}:send_refused`);
    } catch (error) {
      Sentry.captureException(error);
      await settleLifecycleEmail(key, "uncertain").catch(() => undefined);
    }
  }
}

/* --------------------------------------------------------------- cleaners */

async function cleanerEmails(now: Date, dryRun: boolean, summary: Summary, skip: (r: string) => void) {
  const db = createAdminClient();
  const { data: cleaners, error } = await db
    .from("cleaner_profiles")
    .select("id,status,onboarding_complete,created_at,headshot_url,specialist_review_required,skills_assessment_status")
    .in("status", ["pending", "certified", "active"]);
  if (error) throw new Error(`LIFECYCLE_CLEANERS_UNAVAILABLE ${error.code}`);
  const ids = (cleaners ?? []).map((row) => row.id as string);
  if (!ids.length) return;

  const [profiles, services, areas, exams, approvals, jobs, sentRows] = await Promise.all([
    db.from("profiles").select("id,email,full_name,role,notification_preferences").in("id", ids),
    db.from("cleaner_services").select("cleaner_id,service_type").eq("is_active", true).in("cleaner_id", ids),
    db.from("cleaner_working_areas").select("cleaner_id").in("cleaner_id", ids),
    db.from("skills_exam_attempts").select("cleaner_id").eq("passed", true).in("cleaner_id", ids),
    db.from("notifications").select("user_id,created_at").eq("type", "cleaner_approve").in("user_id", ids).order("created_at", { ascending: false }),
    db.from("cleaner_job_responses").select("cleaner_id,responded_at,created_at").eq("response", "accepted").in("cleaner_id", ids).order("created_at", { ascending: false }),
    db.from("lifecycle_email_deliveries").select("event_key,created_at,status").or("event_key.like.lifecycle:cleaner.%,event_key.like.lifecycle:recruitment.alert:%"),
  ]);
  for (const result of [profiles, services, areas, exams, approvals, jobs, sentRows]) {
    if (result.error) throw new Error(`LIFECYCLE_SOURCE_UNAVAILABLE ${result.error.code}`);
  }
  const first = <T extends Record<string, unknown>>(rows: T[] | null, field: string, id: string) => rows?.find((row) => row[field] === id);
  const sent = new Map((sentRows.data ?? []).filter((row) => row.status === "sent").map((row) => [row.event_key as string, row.created_at as string]));
  // Any recorded key (sent, failed or uncertain) is never attempted again.
  const known = new Set((sentRows.data ?? []).map((row) => row.event_key as string));

  for (const cleaner of cleaners ?? []) {
    if (summary.sent >= MAX_SENDS_PER_RUN) return;
    const profile = first(profiles.data, "id", cleaner.id as string);
    if (!profile?.email || profile.role !== "cleaner") continue;
    const live = cleaner.status === "certified" || cleaner.status === "active";
    const activeServices = (services.data ?? []).filter((row) => row.cleaner_id === cleaner.id).map((row) => row.service_type as string);
    const specialist = activeServices.find((service) => requiresSpecialistAssessment(service, cleaner));
    const approval = first(approvals.data, "user_id", cleaner.id as string);
    const job = first(jobs.data, "cleaner_id", cleaner.id as string);
    let lastSignInAt: string | null = null;
    if (live) {
      const meta = await db.rpc("crm_account_metadata", { p_id: cleaner.id });
      if (meta.error) throw new Error(`LIFECYCLE_ACCOUNT_METADATA_UNAVAILABLE ${meta.error.code}`);
      lastSignInAt = (meta.data as { lastLogin?: string | null } | null)?.lastLogin ?? null;
    }
    const actions = cleanerActionsDue(cleaner.id as string, {
      approvedAt: (approval?.created_at as string | undefined) ?? null,
      createdAt: cleaner.created_at as string,
      hasActiveService: activeServices.length > 0,
      hasHeadshot: Boolean(cleaner.headshot_url),
      hasWorkingArea: (areas.data ?? []).some((row) => row.cleaner_id === cleaner.id),
      lastJobAt: ((job?.responded_at ?? job?.created_at) as string | undefined) ?? null,
      lastSignInAt,
      needsSpecialistAssessment: Boolean(specialist),
      status: cleaner.status as string,
      submitted: Boolean(cleaner.onboarding_complete),
    }, sent, now);
    const action = actions.find((candidate) => !known.has(candidate.key));
    if (!action) continue;

    const email = profile.email as string;
    const emailOff = (profile.notification_preferences as { email?: boolean } | null)?.email === false;
    if (action.id !== "recruitment.alert" && (internalAccount(email, "cleaner") || emailOff)) { skip(`${action.id}:internal_or_email_off`); continue; }
    summary.planned.push({ id: action.id, key: action.key, to: action.id === "recruitment.alert" ? "admins" : email });
    if (dryRun || !lifecycleEmailEnabled(action.id)) continue;
    if (!(await claim(action.key))) { skip(`${action.id}:already_claimed`); continue; }

    try {
      const ok = await deliverCleanerAction(action, {
        cleanerId: cleaner.id as string,
        email,
        examPassed: (exams.data ?? []).some((row) => row.cleaner_id === cleaner.id),
        fullName: (profile.full_name as string | null) ?? "",
        specialist,
      });
      await settleLifecycleEmail(action.key, ok ? "sent" : "failed");
      if (ok) summary.sent += 1; else skip(`${action.id}:send_failed`);
    } catch (error) {
      Sentry.captureException(error);
      await settleLifecycleEmail(action.key, "uncertain").catch(() => undefined);
    }
  }
}

async function deliverCleanerAction(
  action: CleanerAction,
  cleaner: { cleanerId: string; email: string; examPassed: boolean; fullName: string; specialist?: string },
) {
  if (action.id === "recruitment.alert") {
    const name = cleaner.fullName || cleaner.email;
    await alertAdmins(
      "cleaner.onboarding_stalled",
      `${name} hasn't finished their application`,
      `${name} started cleaner onboarding 10 days ago and hasn't submitted. They've had two reminder emails; a call may help.`,
      { email: cleaner.email, link: `${appUrl()}/admin/cleaners/${cleaner.cleanerId}`, name },
    );
    return true;
  }
  return sendCleanerLifecycleEmail(action.id, cleaner.email, cleaner.fullName, {
    outstanding_onboarding_steps: outstandingSteps(cleaner),
    service_name: cleaner.specialist ? bookingServiceName({ service_type: cleaner.specialist }) : "",
    training_instructions: `Our onboarding team will arrange it with you. To book it sooner, contact ${recruitmentContactEmail()}.`,
    training_name: "Specialist skills assessment",
  });
}

const CLEANER_LINKS: Record<string, string> = {
  "cleaner.03": "/cleaner/dashboard",
  "cleaner.04": "/cleaner/profile",
  "cleaner.05": "/cleaner/dashboard",
  "cleaner.11": "/cleaner/profile",
  "cleaner.22": "/cleaner/profile",
  "cleaner.24": "/cleaner/dashboard",
};

/** One cleaner lifecycle email through the branded sender. */
export async function sendCleanerLifecycleEmail(id: string, to: string, fullName: string, extra: Record<string, string> = {}) {
  const values: Record<string, string> = { first_name: firstName(fullName), recruitment_contact_email: recruitmentContactEmail(), ...extra };
  const copy = lifecycleCopy(id, values, `${appUrl()}${CLEANER_LINKS[id] ?? "/cleaner/dashboard"}`);
  return sendBrandedEmail({
    data: { ...copy, audience: "cleaner", firstName: values.first_name, preview: preview(id) },
    replyTo: recruitmentContactEmail(),
    template: "outreach.message",
    to,
  });
}

async function claim(key: string) {
  const result = await claimLifecycleEmail(key);
  return result.claimed;
}
