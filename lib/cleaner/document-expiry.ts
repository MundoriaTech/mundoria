import * as Sentry from "@sentry/nextjs";

import {
  addDaysIso,
  addYearsIso,
  DBS_RENEWAL_YEARS,
  daysUntil,
  dbsRenewalDate,
  EXPIRING_SOON_DAYS,
  type ExpiringKind,
} from "@/lib/cleaner/document-due";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

/** Cleaner reminders before right to work or a DBS runs out. */
export const DOCUMENT_REMINDER_DAYS = [60, 30, 14] as const;
/** Admin heads-up before insurance runs out (cleaners get 30/14/7 elsewhere). */
const INSURANCE_ADMIN_DAYS = [30, 14] as const;

function isoDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

function ukDate(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/London",
    year: "numeric",
  });
}

async function cleanerContact(admin: Admin, id: string) {
  const { data } = await admin
    .from("profiles")
    .select("email,full_name")
    .eq("id", id)
    .maybeSingle();
  return {
    email: (data?.email as string | null) ?? null,
    name: (data?.full_name as string | null) ?? "A cleaner",
  };
}

/** True when this cleaner already had this notification for this date. */
async function alreadyNotified(admin: Admin, userId: string, type: string, due: string) {
  const { data } = await admin
    .from("notifications")
    .select("id")
    .eq("user_id", userId)
    .eq("type", type)
    .contains("data", { due })
    .limit(1);
  return Boolean(data?.length);
}

async function notifyCleaner(
  admin: Admin,
  appUrl: string,
  input: {
    body: string;
    cleanerId: string;
    due: string;
    subject: string;
    title: string;
    type: string;
  },
) {
  if (await alreadyNotified(admin, input.cleanerId, input.type, input.due)) return false;
  const { error } = await admin.from("notifications").insert({
    body: input.body,
    data: { cleaner_id: input.cleanerId, due: input.due },
    title: input.title,
    type: input.type,
    user_id: input.cleanerId,
  });
  if (error) {
    Sentry.captureException(error);
    return false;
  }
  const contact = await cleanerContact(admin, input.cleanerId);
  if (contact.email) {
    await sendBrandedEmail({
      data: { appUrl, firstName: contact.name.split(" ")[0], reason: input.body },
      subject: input.subject,
      template: "cleaner.application_needs_info",
      to: contact.email,
    }).catch((emailError) => Sentry.captureException(emailError));
  }
  return true;
}

/**
 * Queue an admin alert once per cleaner, document, stage and due date. The
 * admin-alerts job sends it to every admin by email and push.
 */
async function alertAdminsOnce(
  admin: Admin,
  input: { body: string; cleanerId: string; due: string; key: string; title: string },
) {
  const type = `document_expiry_${input.key}`;
  const { data: existing } = await admin
    .from("admin_alert_queue")
    .select("id")
    .eq("type", type)
    .contains("data", { cleaner_id: input.cleanerId, due: input.due })
    .limit(1);
  if (existing?.length) return;
  const { name } = await cleanerContact(admin, input.cleanerId);
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.mundoria.co.uk";
  await admin.from("admin_alert_queue").insert({
    body: `${name}: ${input.body}`,
    data: {
      cleanerName: name,
      cleanerUrl: `${appUrl}/admin/cleaners/${input.cleanerId}`,
      cleaner_id: input.cleanerId,
      due: input.due,
      name,
    },
    title: input.title,
    type,
  });
}

const LIVE_OR_APPLYING = ["pending", "in_training", "certified", "active"];

/**
 * Daily: remind cleaners before their right to work or DBS runs out, take
 * them off new jobs once it has, and tell admins (email + push) at each step.
 * Also gives admins a heads-up before insurance runs out.
 */
export async function runDocumentExpiryChecks(appUrl: string) {
  const admin = createAdminClient();
  const today = isoDay(new Date());
  const result = { dbsExpired: 0, reminders: 0, rtwExpired: 0 };

  // Right to work: reminders.
  for (const days of DOCUMENT_REMINDER_DAYS) {
    const due = addDaysIso(today, days);
    const { data } = await admin
      .from("cleaner_profiles")
      .select("id")
      .eq("right_to_work_status", "verified")
      .eq("right_to_work_expires_on", due)
      .in("status", LIVE_OR_APPLYING);
    for (const row of data ?? []) {
      const sent = await notifyCleaner(admin, appUrl, {
        body: `Your permission to work in the UK ends on ${ukDate(due)} (${days} days from now). Once you've extended it, get a new share code from GOV.UK and add it in your Mundoria profile so you keep receiving jobs.`,
        cleanerId: row.id as string,
        due,
        subject: `Your right to work ends in ${days} days`,
        title: `Right to work ends in ${days} days`,
        type: `rtw_expiry_reminder_${days}`,
      });
      if (sent) result.reminders += 1;
      await alertAdminsOnce(admin, {
        body: `their right to work ends on ${ukDate(due)} (${days} days). Do a follow-up check on GOV.UK once they send a new share code.`,
        cleanerId: row.id as string,
        due,
        key: `rtw_${days}`,
        title: `A cleaner's right to work ends in ${days} days`,
      });
    }
  }

  // Right to work: ended.
  {
    const { data } = await admin
      .from("cleaner_profiles")
      .select("id,right_to_work_expires_on")
      .lt("right_to_work_expires_on", today)
      .in("right_to_work_status", ["verified", "pending"])
      .in("status", LIVE_OR_APPLYING);
    for (const row of data ?? []) {
      const due = String(row.right_to_work_expires_on);
      const { error } = await admin
        .from("cleaner_profiles")
        .update({ right_to_work_status: "expired" })
        .eq("id", row.id)
        .in("right_to_work_status", ["verified", "pending"]);
      if (error) {
        Sentry.captureException(error);
        continue;
      }
      result.rtwExpired += 1;
      await notifyCleaner(admin, appUrl, {
        body: `Your permission to work in the UK ended on ${ukDate(due)}, so you won't be offered new jobs for now. Get a new share code from GOV.UK and add it in your Mundoria profile, and we'll check it straight away.`,
        cleanerId: row.id as string,
        due,
        subject: "Your right to work has ended",
        title: "Right to work ended",
        type: "rtw_expired",
      });
      await alertAdminsOnce(admin, {
        body: `their right to work ended on ${ukDate(due)}. They won't be offered new jobs until a new share code is checked. Check any jobs they've already accepted.`,
        cleanerId: row.id as string,
        due,
        key: "rtw_expired",
        title: "A cleaner's right to work has ended",
      });
    }
  }

  // DBS: reminders before the 3-year renewal.
  for (const days of DOCUMENT_REMINDER_DAYS) {
    const due = addDaysIso(today, days);
    const issuedOn = addYearsIso(due, -DBS_RENEWAL_YEARS);
    const { data } = await admin
      .from("cleaner_profiles")
      .select("id")
      .eq("dbs_document_status", "verified")
      .eq("dbs_issued_on", issuedOn)
      .in("status", LIVE_OR_APPLYING);
    for (const row of data ?? []) {
      const sent = await notifyCleaner(admin, appUrl, {
        body: `Your DBS check is due for renewal on ${ukDate(due)} (${days} days from now). Mundoria asks for a new check every ${DBS_RENEWAL_YEARS} years. Apply for a new one, then upload it in your Mundoria profile with its issue date so you keep receiving jobs.`,
        cleanerId: row.id as string,
        due,
        subject: `Your DBS check needs renewing in ${days} days`,
        title: `DBS renewal due in ${days} days`,
        type: `dbs_renewal_reminder_${days}`,
      });
      if (sent) result.reminders += 1;
      await alertAdminsOnce(admin, {
        body: `their DBS check is due for renewal on ${ukDate(due)} (${days} days).`,
        cleanerId: row.id as string,
        due,
        key: `dbs_${days}`,
        title: `A cleaner's DBS renewal is due in ${days} days`,
      });
    }
  }

  // DBS: renewal date passed.
  {
    const cutoff = addYearsIso(today, -DBS_RENEWAL_YEARS);
    const { data } = await admin
      .from("cleaner_profiles")
      .select("id,dbs_issued_on")
      .lt("dbs_issued_on", cutoff)
      .in("dbs_document_status", ["verified", "pending"])
      .in("status", LIVE_OR_APPLYING);
    for (const row of data ?? []) {
      const due = dbsRenewalDate(row.dbs_issued_on as string) ?? today;
      const { error } = await admin
        .from("cleaner_profiles")
        .update({ dbs_document_status: "expired", dbs_verified: false })
        .eq("id", row.id)
        .in("dbs_document_status", ["verified", "pending"]);
      if (error) {
        Sentry.captureException(error);
        continue;
      }
      result.dbsExpired += 1;
      await notifyCleaner(admin, appUrl, {
        body: `Your DBS check is now more than ${DBS_RENEWAL_YEARS} years old, so you won't be offered new jobs for now. Upload a new DBS certificate with its issue date in your Mundoria profile, and we'll check it straight away.`,
        cleanerId: row.id as string,
        due,
        subject: "Your DBS check needs renewing",
        title: "DBS renewal needed",
        type: "dbs_expired",
      });
      await alertAdminsOnce(admin, {
        body: `their DBS check passed ${DBS_RENEWAL_YEARS} years on ${ukDate(due)}. They won't be offered new jobs until a new certificate is approved. Check any jobs they've already accepted.`,
        cleanerId: row.id as string,
        due,
        key: "dbs_expired",
        title: "A cleaner's DBS check needs renewing",
      });
    }
  }

  // Insurance: admin heads-up (cleaner reminders and expiry run elsewhere).
  for (const days of INSURANCE_ADMIN_DAYS) {
    const due = addDaysIso(today, days);
    const { data } = await admin
      .from("cleaner_profiles")
      .select("id")
      .eq("insurance_status", "verified")
      .eq("insurance_expiry_date", due)
      .in("status", LIVE_OR_APPLYING);
    for (const row of data ?? []) {
      await alertAdminsOnce(admin, {
        body: `their insurance runs out on ${ukDate(due)} (${days} days). They've been asked to upload the renewed certificate.`,
        cleanerId: row.id as string,
        due,
        key: `insurance_${days}`,
        title: `A cleaner's insurance runs out in ${days} days`,
      });
    }
  }

  return result;
}

export type ExpiringItem = {
  cleanerId: string;
  daysLeft: number;
  due: string;
  email: string | null;
  kind: ExpiringKind;
  name: string;
  status: string;
};

/** Everything already expired or due within EXPIRING_SOON_DAYS. */
export async function listExpiringDocuments(): Promise<ExpiringItem[]> {
  const admin = createAdminClient();
  const today = isoDay(new Date());
  const horizon = addDaysIso(today, EXPIRING_SOON_DAYS);
  const dbsHorizon = addYearsIso(horizon, -DBS_RENEWAL_YEARS);
  const { data } = await admin
    .from("cleaner_profiles")
    .select(
      "id,status,insurance_expiry_date,insurance_status,right_to_work_expires_on,right_to_work_status,dbs_issued_on,dbs_document_status,profile:profiles!cleaner_profiles_id_fkey(full_name,email)",
    )
    .in("status", LIVE_OR_APPLYING)
    .or(
      `insurance_expiry_date.lte.${horizon},right_to_work_expires_on.lte.${horizon},dbs_issued_on.lte.${dbsHorizon}`,
    );

  const items: ExpiringItem[] = [];
  for (const row of data ?? []) {
    const profile = (Array.isArray(row.profile) ? row.profile[0] : row.profile) as
      | { email?: string | null; full_name?: string | null }
      | null;
    const base = {
      cleanerId: row.id as string,
      email: profile?.email ?? null,
      name: profile?.full_name ?? "Cleaner",
    };
    const consider = (kind: ExpiringKind, due: string | null, status: string | null) => {
      if (!due || due > horizon) return;
      // Only documents that were approved or are awaiting review.
      if (!["verified", "pending", "expired"].includes(String(status))) return;
      items.push({ ...base, daysLeft: daysUntil(due, today), due, kind, status: String(status) });
    };
    consider("insurance", row.insurance_expiry_date as string | null, row.insurance_status as string);
    consider(
      "right_to_work",
      row.right_to_work_expires_on as string | null,
      row.right_to_work_status as string,
    );
    consider("dbs", dbsRenewalDate(row.dbs_issued_on as string | null), row.dbs_document_status as string);
  }
  return items.sort((a, b) => a.due.localeCompare(b.due));
}
