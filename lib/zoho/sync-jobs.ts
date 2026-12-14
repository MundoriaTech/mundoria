import * as Sentry from "@sentry/nextjs";

import { bookingsReady, syncOnboardingCall } from "@/lib/zoho/onboarding-call";
import { alertAdmins } from "@/lib/notifications/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadCleanerSnapshot } from "@/lib/zoho/cleaner-snapshot";
import {
  addZohoCrmNote,
  createZohoSalesEnquiry,
  isZohoCrmConfigured,
  updateZohoCrmRecordStrict,
  upsertZohoCrmRecordStrict,
  zohoNameFields,
} from "@/lib/zoho/crm";
import { CrmRetryError } from "@/lib/zoho/crm-api";
import { crmReconciliationEnabled, syncCrmEntity } from "@/lib/zoho/crm-reconciliation";
import type { CrmEntity } from "@/lib/zoho/crm-snapshot";
import { ZohoPermanentError } from "@/lib/zoho/http";
import {
  CRM_ENQUIRY_STATUS,
  CRM_ENQUIRY_TYPE,
  CRM_LEAD_STATUS,
  CRM_USER_TYPE,
  RECRUIT_ACTIVATION,
  RECRUIT_LIFECYCLE,
  ukDate,
} from "@/lib/zoho/mapping";
import { maySyncZohoEmail } from "@/lib/zoho/preview";
import { salesIntakeConfig } from "@/lib/zoho/sales-intake";
import { isZohoRecruitConfigured, upsertZohoCandidateStrict } from "@/lib/zoho/recruit";

/**
 * Mundoria → Zoho write-back for everything the website forms don't cover:
 * admin decisions on cleaners, the call desk and leads page, bookings,
 * disputes, refunds and AI calls. Each change is tried at once; a failure
 * stays in zoho_sync_jobs and the run-outreach cron retries it with backoff.
 * Refusals that retrying cannot fix (missing scope, rejected value) stop
 * straight away with the reason kept on the row.
 */

type Person = { email: string; fullName: string; phone?: string | null; userId?: string | null };

export type ZohoSyncJob =
  | { kind: "crm_record"; payload: { entityType: CrmEntity; entityId: string } }
  /** Re-send the cleaner's whole Recruit picture (latest state wins). */
  | { kind: "onboarding_call"; payload: { cleanerId: string } }
  | { kind: "cleaner_snapshot"; payload: { cleanerId: string } }
  /** A cleaner account deleted in Mundoria: close the candidate. */
  | { kind: "candidate_closed"; payload: { person: Person; reason: string } }
  /** Pipeline status on the person's Sales lead (website callback lead). */
  | { kind: "sales_lead_status"; payload: { enquiryStatus?: string | null; leadId: string; leadStatus?: string | null } }
  /** A note on the Sales lead, or on the customer's Contact. */
  | {
      kind: "crm_note";
      payload: {
        content: string;
        target: { leadId: string; type: "sales_lead" } | { person: Person; type: "contact" };
        title: string;
      };
    }
  /** Fields on the customer's Contact (e.g. Account_Status). */
  | { kind: "contact_fields"; payload: { fields: Record<string, unknown>; person: Person } }
  /** A lead added by hand in admin becomes a Sales lead (callbacks have their own intake). */
  | { kind: "sales_lead_create"; payload: { addedBy: string; leadId: string; notes?: string | null; source: string } };

type JobRow = {
  attempts: number;
  id: string | null;
  kind: ZohoSyncJob["kind"];
  payload: ZohoSyncJob["payload"];
  /** zoho_sync_jobs.version when this run took the row (see persist). */
  version: number;
};

const TABLE = "zoho_sync_jobs";
const MAX_ATTEMPTS = 8;
/** While a job runs it is leased this long, so another run leaves it alone. */
const LEASE_MS = 5 * 60_000;
/** Finished rows are kept this long for the audit trail, then pruned. */
const KEEP_DONE_DAYS = 60;

class Skip extends Error {}

function dedupeKeyFor(job: ZohoSyncJob) {
  if (job.kind === "crm_record") return `crm:${job.payload.entityType}:${job.payload.entityId}`;
  if (job.kind === "onboarding_call") return `call:${job.payload.cleanerId}`;
  if (job.kind === "cleaner_snapshot") return `cleaner:${job.payload.cleanerId}`;
  if (job.kind === "sales_lead_status") return `sales-lead:${job.payload.leadId}`;
  if (job.kind === "sales_lead_create") return `sales-lead-create:${job.payload.leadId}`;
  return null;
}

function configuredFor(kind: ZohoSyncJob["kind"]) {
  if (kind === "onboarding_call") return bookingsReady();
  return kind === "cleaner_snapshot" || kind === "candidate_closed" ? isZohoRecruitConfigured() : isZohoCrmConfigured();
}

/**
 * Record a change for Zoho and try it now. Never throws, and never blocks the
 * admin's action for more than one Zoho round trip.
 */
export async function queueZohoSync(job: ZohoSyncJob) {
  if (!configuredFor(job.kind)) return;
  const row = await persist(job).catch(() => null);
  await runJob(row ?? { attempts: 0, id: null, kind: job.kind, payload: job.payload, version: 0 });
}

/** Several changes from one action, run one after another. */
export async function queueZohoSyncs(jobs: ZohoSyncJob[]) {
  for (const job of jobs) await queueZohoSync(job);
}

async function persist(job: ZohoSyncJob): Promise<JobRow | null> {
  const admin = createAdminClient();
  const dedupeKey = dedupeKeyFor(job);
  const leaseUntil = () => new Date(Date.now() + LEASE_MS).toISOString();
  let lastCode: string | undefined;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data, error } = await admin
      .from(TABLE)
      .insert({ dedupe_key: dedupeKey, kind: job.kind, next_attempt_at: leaseUntil(), payload: job.payload })
      .select("id,attempts,version")
      .single();
    if (data) {
      return { attempts: 0, id: data.id as string, kind: job.kind, payload: job.payload, version: Number(data.version ?? 0) };
    }
    lastCode = error?.code;
    if (error?.code !== "23505" || !dedupeKey) break;
    // An open job for the same record takes this newer change. Bumping the
    // version (compare-and-set) means a run still sending the older change
    // cannot mark this one done; this call then runs the newer one itself.
    const { data: open } = await admin
      .from(TABLE)
      .select("id,attempts,version")
      .eq("dedupe_key", dedupeKey)
      .is("completed_at", null)
      .is("failed_at", null)
      .maybeSingle();
    // Finished in between: the slot is free again, so insert on the next pass.
    if (!open) continue;
    const version = Number(open.version ?? 0) + 1;
    const { data: taken } = await admin
      .from(TABLE)
      .update({ next_attempt_at: leaseUntil(), payload: job.payload, version })
      .eq("id", open.id)
      .eq("version", Number(open.version ?? 0))
      .is("completed_at", null)
      .is("failed_at", null)
      .select("id")
      .maybeSingle();
    if (taken) {
      return { attempts: Number(open.attempts ?? 0), id: open.id as string, kind: job.kind, payload: job.payload, version };
    }
  }
  Sentry.captureMessage(`Zoho sync job not saved (${lastCode ?? "unknown"}); running once without retries`, "warning");
  return null;
}

async function runJob(row: JobRow) {
  const admin = createAdminClient();
  const now = () => new Date().toISOString();
  // Only the run holding the current version may close or reschedule the
  // row; if a newer change arrived meanwhile, its own run owns the row now.
  const settle = async (fields: Record<string, unknown>) => {
    if (!row.id) return;
    const result = await admin.from(TABLE).update(fields).eq("id", row.id).eq("version", row.version);
    if (result.error) throw new Error("ZOHO_QUEUE_CHECKPOINT_FAILED");
  };
  try {
    await perform({ kind: row.kind, payload: row.payload } as ZohoSyncJob);
    await settle({ completed_at: now(), last_error: null });
    return "done" as const;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof Skip) {
      await settle({ completed_at: now(), last_error: `skipped: ${message}` });
      return "skipped" as const;
    }
    const attempts = row.attempts + 1;
    const permanent = error instanceof ZohoPermanentError || attempts >= MAX_ATTEMPTS;
    if (permanent) Sentry.captureMessage(`Zoho sync gave up (${row.kind}): ${message}`, "warning");
    else if (!row.id) Sentry.captureException(error);
    const backoffMinutes = Math.min(360, 5 * 2 ** (attempts - 1));
    await settle({
      attempts,
      last_error: message.slice(0, 500),
      ...(permanent ? { failed_at: now() } : { next_attempt_at: new Date(Date.now() + Math.max(backoffMinutes * 60_000, error instanceof CrmRetryError ? error.retryAfterMs : 0)).toISOString() }),
    });
    return permanent ? ("failed" as const) : ("retry" as const);
  }
}

/** Cron (run-outreach, every 5 minutes): retry due jobs, prune old finished ones. */
export async function drainZohoSyncJobs(limit = 30) {
  const admin = createAdminClient();
  const deadline = Date.now() + 150_000;
  const nowIso = new Date().toISOString();
  let due = admin.from(TABLE).select("id,kind,payload,attempts,version");
  if (!bookingsReady()) due = due.neq("kind","onboarding_call");
  if (!isZohoRecruitConfigured()) due = due.not("kind", "in", "(cleaner_snapshot,candidate_closed)");
  if (!crmReconciliationEnabled()) due = due.neq("kind", "crm_record");
  const { data, error } = await due
    .is("completed_at", null)
    .is("failed_at", null)
    .lte("next_attempt_at", nowIso)
    .order("next_attempt_at", { ascending: true })
    .limit(limit);
  if (error) throw new Error("ZOHO_QUEUE_READ_FAILED");
  const counts = { done: 0, failed: 0, retry: 0, skipped: 0 };
  for (const row of data ?? []) {
    if (Date.now() > deadline) break; // Leave unclaimed jobs for the next heartbeat.
    // Lease it only if nobody else did since the read (overlapping runs).
    const { data: leased, error: leaseError } = await admin
      .from(TABLE)
      .update({ next_attempt_at: new Date(Date.now() + LEASE_MS).toISOString() })
      .eq("id", row.id)
      .eq("version", Number(row.version ?? 0))
      .lte("next_attempt_at", nowIso)
      .is("completed_at", null)
      .select("id")
      .maybeSingle();
    if (leaseError) throw new Error("ZOHO_QUEUE_LEASE_FAILED");
    if (!leased) continue;
    const result = await runJob({
      attempts: Number(row.attempts ?? 0),
      id: row.id as string,
      kind: row.kind as ZohoSyncJob["kind"],
      payload: row.payload as ZohoSyncJob["payload"],
      version: Number(row.version ?? 0),
    });
    counts[result] += 1;
    // A recoverable provider failure can be account-wide (rate limit/outage).
    // Stop this batch rather than burning credits on the remaining records.
    if (result === "retry") break;
  }
  await alertFailuresOncePerDay().catch((error) => Sentry.captureException(error));
  // Failed rows stay for review; delivered and skipped ones are pruned.
  await admin
    .from(TABLE)
    .delete()
    .not("completed_at", "is", null)
    .lt("completed_at", new Date(Date.now() - KEEP_DONE_DAYS * 24 * 60 * 60 * 1000).toISOString());
  if (crmReconciliationEnabled()) {
    await admin.from("zoho_crm_sync_log").delete().lt("created_at", new Date(Date.now() - KEEP_DONE_DAYS * 86400000).toISOString());
  }
  return counts;
}

const FAILURE_ALERT_KIND = "failure_alert";

/**
 * One admin alert a day at most when Zoho refused changes for good (a missing
 * scope or a value the org rejects), so a whole class of failures never goes
 * unseen and never floods the team. The day's marker is a finished row in the
 * same table, pruned with the others.
 */
async function alertFailuresOncePerDay() {
  const admin = createAdminClient();
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data: alerted } = await admin
    .from(TABLE)
    .select("id")
    .eq("kind", FAILURE_ALERT_KIND)
    .gte("created_at", dayAgo)
    .limit(1);
  if (alerted?.length) return;
  const { data: failed } = await admin
    .from(TABLE)
    .select("kind,last_error,failed_at")
    .gte("failed_at", dayAgo)
    .order("failed_at", { ascending: false })
    .limit(200);
  if (!failed?.length) return;
  const byKind = new Map<string, number>();
  for (const row of failed) byKind.set(row.kind as string, (byKind.get(row.kind as string) ?? 0) + 1);
  const kinds = Array.from(byKind.entries()).map(([kind, count]) => `${kind.replaceAll("_", " ")}: ${count}`).join(", ");
  await admin.from(TABLE).insert({
    completed_at: new Date().toISOString(),
    kind: FAILURE_ALERT_KIND,
    payload: { failed: failed.length },
  });
  await alertAdmins(
    "zoho.sync_failed",
    `Zoho refused ${failed.length} change${failed.length === 1 ? "" : "s"} in the last day`,
    `These didn't reach Zoho and won't be retried (${kinds}). Latest reason: ${String(failed[0].last_error ?? "unknown").slice(0, 300)}. ` +
      "A missing Notes scope or a picklist value Zoho doesn't have are the usual causes; see docs/zoho-crm.md.",
    { failed: failed.length },
  );
}

/** Counts for admin › Voice / health checks: what is waiting or stuck. */
export async function zohoSyncBacklog() {
  const admin = createAdminClient();
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const [pending, failed, oldest] = await Promise.all([
    admin.from(TABLE).select("id", { count: "exact", head: true }).is("completed_at", null).is("failed_at", null),
    admin.from(TABLE).select("id", { count: "exact", head: true }).gte("failed_at", dayAgo),
    admin
      .from(TABLE)
      .select("created_at")
      .is("completed_at", null)
      .is("failed_at", null)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);
  return {
    failedLastDay: failed.count ?? 0,
    oldestPendingAt: (oldest.data?.created_at as string | undefined) ?? null,
    pending: pending.count ?? 0,
  };
}

async function perform(job: ZohoSyncJob) {
  switch (job.kind) {
    case "crm_record": {
      await syncCrmEntity(job.payload.entityType, job.payload.entityId);
      return;
    }
    case "onboarding_call": {
      await syncOnboardingCall(job.payload.cleanerId);
      return;
    }
    case "cleaner_snapshot": {
      const snapshot = await loadCleanerSnapshot(job.payload.cleanerId);
      if (!snapshot) throw new Skip("cleaner not found");
      if (!maySyncZohoEmail(snapshot.person.email)) throw new Skip("email not synced");
      await upsertZohoCandidateStrict(snapshot.person, snapshot.fields);
      return;
    }
    case "candidate_closed": {
      const { person, reason } = job.payload;
      if (!maySyncZohoEmail(person.email)) throw new Skip("email not synced");
      await upsertZohoCandidateStrict(
        { email: person.email, fullName: person.fullName, phone: person.phone, userId: person.userId ?? "" },
        {
          Activation_Review: RECRUIT_ACTIVATION.onHold,
          Cleaner_Lifecycle_Stage: RECRUIT_LIFECYCLE.rejected,
          Next_Operations_Action: `Account deleted in Mundoria: ${reason}`.slice(0, 255),
        },
      );
      return;
    }
    case "sales_lead_status": {
      const zohoLeadId = await zohoSalesLeadId(job.payload.leadId);
      const fields: Record<string, unknown> = {};
      if (job.payload.leadStatus) fields.Lead_Status = job.payload.leadStatus;
      if (job.payload.enquiryStatus) fields.Enquiry_Status = job.payload.enquiryStatus;
      if (!Object.keys(fields).length) throw new Skip("nothing to change");
      await updateZohoCrmRecordStrict("Leads", zohoLeadId, fields);
      return;
    }
    case "crm_note": {
      const { content, target, title } = job.payload;
      if (target.type === "sales_lead") {
        await addZohoCrmNote("Leads", await zohoSalesLeadId(target.leadId), title, content);
        return;
      }
      await addZohoCrmNote("Contacts", await contactId(target.person), title, content);
      return;
    }
    case "contact_fields": {
      const id = await contactId(job.payload.person);
      await updateZohoCrmRecordStrict("Contacts", id, job.payload.fields);
      return;
    }
    case "sales_lead_create": {
      await createSalesLeadForHandAddedLead(job.payload);
      return;
    }
  }
}

/** How a hand-added lead reached us, in the org's Lead_Source picklist where one fits. */
const HAND_ADDED_SOURCE: Record<string, string | undefined> = {
  event: "Trade Show",
  referral: "External Referral",
};

async function createSalesLeadForHandAddedLead(input: { addedBy: string; leadId: string; notes?: string | null; source: string }) {
  const config = salesIntakeConfig();
  if (!config) throw new Skip("sales intake not configured");
  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("zoho_sales_intake")
    .select("zoho_lead_id")
    .eq("lead_id", input.leadId)
    .maybeSingle();
  if (existing?.zoho_lead_id) throw new Skip("already has a Zoho sales lead");
  const { data: lead } = await admin
    .from("leads")
    .select("email,first_name,last_name,phone,do_not_contact,status")
    .eq("id", input.leadId)
    .maybeSingle();
  if (!lead) throw new Skip("lead not found");
  const email = String(lead.email ?? "").trim().toLowerCase();
  if (!email || !maySyncZohoEmail(email)) throw new Skip("no email Zoho can use");
  if (lead.do_not_contact) throw new Skip("do not contact");
  const how = input.source.replaceAll("_", " ");
  const zohoLeadId = await createZohoSalesEnquiry(
    {
      Company: "Household enquiry",
      Description: [`Added by hand in Mundoria admin by ${input.addedBy} (${how}).`, input.notes?.trim() || null]
        .filter(Boolean)
        .join("\n")
        .slice(0, 2000),
      Email: email,
      Enquiry_Date: ukDate(),
      Enquiry_Status: CRM_ENQUIRY_STATUS.new,
      Enquiry_Type: CRM_ENQUIRY_TYPE.cleaning,
      First_Name: String(lead.first_name ?? "").slice(0, 40) || undefined,
      Last_Name: String(lead.last_name ?? "").slice(0, 80) || String(lead.first_name ?? "Lead").slice(0, 80),
      ...(HAND_ADDED_SOURCE[input.source] ? { Lead_Source: HAND_ADDED_SOURCE[input.source] } : {}),
      Lead_Status: CRM_LEAD_STATUS.newUntouched,
      Phone: (lead.phone as string | null) || undefined,
      User_Type: CRM_USER_TYPE.customer,
      [config.keyField]: input.leadId,
    },
    config.ruleId,
    config.keyField,
  );
  await admin.from("zoho_sales_intake").upsert(
    {
      attempts: 1,
      callback_id: null,
      completed_at: new Date().toISOString(),
      last_error: null,
      lead_id: input.leadId,
      next_attempt_at: new Date().toISOString(),
      zoho_lead_id: zohoLeadId,
    },
    { onConflict: "lead_id" },
  );
}

/** The CRM lead made for this person's website callback (zoho_sales_intake). */
async function zohoSalesLeadId(leadId: string) {
  const { data } = await createAdminClient()
    .from("zoho_sales_intake")
    .select("zoho_lead_id,completed_at")
    .eq("lead_id", leadId)
    .maybeSingle();
  const id = (data?.zoho_lead_id as string | null | undefined) ?? null;
  if (id) return id;
  // The Sales lead is still being created: try again later, don't drop it.
  if (data && !data.completed_at) throw new Error("Zoho sales lead not created yet");
  throw new Skip("no Zoho sales lead for this person");
}

/**
 * The customer's Contact id, found by an email upsert. That also fills in a
 * Contact for a customer who signed up before the Zoho sync existed. The
 * latest name and phone come from Mundoria when the account still exists.
 */
async function contactId(person: Person) {
  if (crmReconciliationEnabled() && person.userId) {
    const result = await syncCrmEntity("contact", person.userId);
    if (!result.id) throw new Skip("excluded CRM contact");
    return result.id;
  }
  let current = person;
  if (person.userId) {
    const { data } = await createAdminClient()
      .from("profiles")
      .select("email,full_name,phone,role")
      .eq("id", person.userId)
      .maybeSingle();
    if (data?.role && data.role !== "customer") throw new Skip("not a customer");
    if (data?.email) current = { email: String(data.email), fullName: String(data.full_name ?? ""), phone: data.phone as string | null, userId: person.userId };
  }
  const email = current.email.trim().toLowerCase();
  if (!email || !maySyncZohoEmail(email)) throw new Skip("email not synced");
  return upsertZohoCrmRecordStrict("Contacts", {
    Email: email,
    ...zohoNameFields(current.fullName),
    Phone: current.phone?.trim() || undefined,
    User_Type: CRM_USER_TYPE.customer,
  });
}

/* ------------------------------------------------------------------ */
/* Helpers the routes call. Each builds the job(s) and never throws.   */
/* ------------------------------------------------------------------ */

/** Any change to a cleaner (admin decision, application, profile, documents). */
export function syncCleanerToZoho(cleanerId: string) {
  return queueZohoSync({ kind: "cleaner_snapshot", payload: { cleanerId } }).catch((error) => Sentry.captureException(error));
}

/** A note on the customer's Contact, by their Mundoria user id. */
export function noteCustomerInZoho(userId: string | null | undefined, title: string, content: string) {
  if (!userId) return Promise.resolve();
  return queueZohoSync({
    kind: "crm_note",
    payload: { content, target: { person: { email: "", fullName: "", userId }, type: "contact" }, title },
  }).catch((error) => Sentry.captureException(error));
}

/** A note on the person's website Sales lead (skipped when they have none). */
export function noteSalesLeadInZoho(leadId: string, title: string, content: string) {
  return queueZohoSync({
    kind: "crm_note",
    payload: { content, target: { leadId, type: "sales_lead" }, title },
  }).catch((error) => Sentry.captureException(error));
}

export function setSalesLeadStatusInZoho(leadId: string, leadStatus: string | null, enquiryStatus?: string | null) {
  return queueZohoSync({
    kind: "sales_lead_status",
    payload: { enquiryStatus: enquiryStatus ?? null, leadId, leadStatus },
  }).catch((error) => Sentry.captureException(error));
}

/**
 * An account deleted from admin. Cleaners: the Recruit candidate is closed.
 * Customers: a note on the Contact, plus Account_Status when the org has a
 * value for it (ZOHO_CRM_ACCOUNT_STATUS_DELETED; the stock list only has
 * Verified / Unverified, and an unlisted value would not match any filter).
 */
export function closeAccountInZoho(input: {
  email: string | null;
  fullName: string | null;
  reason: string;
  role: string | null;
}) {
  if (!input.email) return Promise.resolve();
  const person: Person = { email: input.email, fullName: input.fullName ?? "" };
  if (input.role === "cleaner") {
    return queueZohoSync({ kind: "candidate_closed", payload: { person, reason: input.reason } }).catch((error) =>
      Sentry.captureException(error),
    );
  }
  if (input.role !== "customer") return Promise.resolve();
  const deletedValue = process.env.ZOHO_CRM_ACCOUNT_STATUS_DELETED?.trim();
  return queueZohoSyncs([
    {
      kind: "crm_note",
      payload: {
        content: `The Mundoria account for ${input.email} was deleted by an admin. Reason: ${input.reason}`,
        target: { person, type: "contact" },
        title: "Mundoria account deleted",
      },
    },
    ...(deletedValue
      ? [{ kind: "contact_fields" as const, payload: { fields: { Account_Status: deletedValue }, person } }]
      : []),
  ]).catch((error) => Sentry.captureException(error));
}

/** A lead added by hand in admin: create their Sales lead in Zoho. */
export function createSalesLeadInZoho(input: { addedBy: string; leadId: string; notes?: string | null; source: string }) {
  return queueZohoSync({ kind: "sales_lead_create", payload: input }).catch((error) => Sentry.captureException(error));
}
