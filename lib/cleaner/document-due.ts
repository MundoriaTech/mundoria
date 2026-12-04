/**
 * Pure date rules for documents that run out (safe for client components).
 * The daily checks that act on them live in document-expiry.ts.
 */

/** DBS certificates are renewed every 3 years. */
export const DBS_RENEWAL_YEARS = 3;
/** Reminders start, and early renewal opens, this many days before. */
export const EXPIRING_SOON_DAYS = 60;

/** Right-to-work and DBS reminder thresholds (ADM-09.01). */
export const DOCUMENT_REMINDER_DAYS = [60, 30, 14, 7, 1] as const;
/** Insurance reminder thresholds for cleaners and admin (ADM-09.01). */
export const INSURANCE_REMINDER_DAYS = [30, 14, 7, 1] as const;

export type ExpiringKind = "dbs" | "insurance" | "right_to_work";

export const EXPIRING_LABELS: Record<ExpiringKind, string> = {
  dbs: "DBS check",
  insurance: "Insurance",
  right_to_work: "Right to work",
};

export function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysIso(day: string, days: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function addYearsIso(day: string, years: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return date.toISOString().slice(0, 10);
}

/** The day a DBS needs renewing, from its issue date. */
export function dbsRenewalDate(issuedOn: string | null | undefined) {
  if (!issuedOn || !/^\d{4}-\d{2}-\d{2}/.test(issuedOn)) return null;
  return addYearsIso(issuedOn.slice(0, 10), DBS_RENEWAL_YEARS);
}

/** Whole days from today to `day` (negative once it has passed). */
export function daysUntil(day: string, today = todayIso()) {
  return Math.round(
    (new Date(`${day}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) /
      86_400_000,
  );
}

type DueRow = {
  dbs_issued_on?: string | null;
  insurance_expiry_date?: string | null;
  right_to_work_expires_on?: string | null;
};

/** When this document runs out (or needs renewing), if it does. */
export function documentDueDate(kind: string, row: DueRow) {
  if (kind === "insurance") return row.insurance_expiry_date?.slice(0, 10) ?? null;
  if (kind === "right_to_work") return row.right_to_work_expires_on?.slice(0, 10) ?? null;
  if (kind === "dbs") return dbsRenewalDate(row.dbs_issued_on);
  return null;
}

/** An approved document a cleaner may renew early: due within 60 days. */
export function documentRenewableEarly(kind: string, row: DueRow, today = todayIso()) {
  const due = documentDueDate(kind, row);
  return Boolean(due && daysUntil(due, today) <= EXPIRING_SOON_DAYS);
}
