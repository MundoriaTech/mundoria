/**
 * Expected cron jobs (ADM-26.01). Source of truth for schedules matches
 * docs/cron-job-org.md; the action-items job is included even though it is
 * undocumented there today.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type CronJobId =
  | "abandoned-booking-reminders"
  | "action-items"
  | "admin-alerts"
  | "apply-rating-holds"
  | "calculate-scores"
  | "capture-payments"
  | "check-no-shows"
  | "confirmation-gates"
  | "expire-job-offers"
  | "insurance-expiry"
  | "insurance-reminders"
  | "preauth-payments"
  | "process-payouts"
  | "recurring-payments"
  | "run-outreach"
  | "weekly-lead-report";

export type CronJobDefinition = {
  /** Audit action written on each successful/failed run. */
  auditAction: string;
  /** Cron expression shown in admin (informational). */
  schedule: string;
  /**
   * How long after the last success before the job is considered stale.
   * Jobs with no successful heartbeat yet are shown as unknown, not stale,
   * so a fresh deploy does not flood the action centre.
   */
  staleAfterMs: number;
  title: string;
};

/** Stale = 2× cadence + small buffer, so one missed tick does not page. */
export const CRON_JOBS: Record<CronJobId, CronJobDefinition> = {
  "admin-alerts": {
    auditAction: "admin_alerts_run",
    schedule: "*/5 * * * *",
    staleAfterMs: 2 * 5 * MINUTE + 2 * MINUTE,
    title: "Admin alerts",
  },
  "check-no-shows": {
    auditAction: "check_no_shows_run",
    schedule: "*/15 * * * *",
    staleAfterMs: 2 * 15 * MINUTE + 5 * MINUTE,
    title: "Check no-shows",
  },
  "expire-job-offers": {
    auditAction: "expire_job_offers_run",
    schedule: "*/5 * * * *",
    staleAfterMs: 2 * 5 * MINUTE + 2 * MINUTE,
    title: "Expire job offers",
  },
  "confirmation-gates": {
    auditAction: "confirmation_gates_run",
    schedule: "*/10 * * * *",
    staleAfterMs: 2 * 10 * MINUTE + 3 * MINUTE,
    title: "Confirmation gates",
  },
  "apply-rating-holds": {
    auditAction: "apply_rating_holds_run",
    schedule: "0 * * * *",
    staleAfterMs: 2 * HOUR + 15 * MINUTE,
    title: "Apply rating holds",
  },
  "process-payouts": {
    auditAction: "process_payouts_run",
    schedule: "0 6 * * 1",
    staleAfterMs: 8 * DAY,
    title: "Weekly payouts",
  },
  "calculate-scores": {
    auditAction: "cleaner_scores_calculated",
    schedule: "0 0 1 * *",
    staleAfterMs: 35 * DAY,
    title: "Monthly scores",
  },
  "insurance-expiry": {
    auditAction: "insurance_expiry_run",
    schedule: "0 1 * * *",
    staleAfterMs: 2 * DAY + 2 * HOUR,
    title: "Insurance expiry (retired)",
  },
  "insurance-reminders": {
    auditAction: "insurance_reminders_run",
    schedule: "0 2 * * *",
    staleAfterMs: 2 * DAY + 2 * HOUR,
    title: "Document reminders and finance checks",
  },
  "recurring-payments": {
    auditAction: "recurring_payments_run",
    schedule: "0 9 * * *",
    staleAfterMs: 2 * DAY + 2 * HOUR,
    title: "Recurring payments",
  },
  "preauth-payments": {
    auditAction: "preauth_payments_run",
    schedule: "*/15 * * * *",
    staleAfterMs: 2 * 15 * MINUTE + 5 * MINUTE,
    title: "Pre-auth payments",
  },
  "capture-payments": {
    auditAction: "capture_payments_run",
    schedule: "*/15 * * * *",
    staleAfterMs: 2 * 15 * MINUTE + 5 * MINUTE,
    title: "Capture payments",
  },
  "abandoned-booking-reminders": {
    auditAction: "abandoned_booking_reminders_run",
    schedule: "*/15 * * * *",
    staleAfterMs: 2 * 15 * MINUTE + 5 * MINUTE,
    title: "Abandoned bookings",
  },
  "run-outreach": {
    auditAction: "run_outreach_run",
    schedule: "*/5 * * * *",
    staleAfterMs: 2 * 5 * MINUTE + 2 * MINUTE,
    title: "Run outreach",
  },
  "weekly-lead-report": {
    auditAction: "weekly_lead_report_run",
    schedule: "0 9 * * 1",
    staleAfterMs: 8 * DAY,
    title: "Weekly lead report",
  },
  "action-items": {
    auditAction: "action_items_sweep",
    schedule: "*/10 * * * *",
    staleAfterMs: 2 * 10 * MINUTE + 5 * MINUTE,
    title: "Action items",
  },
};

export const CRON_JOB_IDS = Object.keys(CRON_JOBS) as CronJobId[];
