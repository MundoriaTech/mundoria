import { BOOKING_MIN_LEAD_HOURS, hoursFromNow } from "@/lib/bookings/lead-time";

type Schedule = { scheduledDate: string; scheduledTime: string };
type PreparedDraft = {
  completed_at: string | null;
  prepared_by?: string | null;
  user_id: string | null;
  draft: object;
};

/** Reserved server-owned data inside the existing draft JSON; no migration. */
export function preparedSchedule(draft: object): Schedule | null {
  const value = (draft as Record<string, unknown>).adminApprovedSchedule ?? draft;
  if (!value || typeof value !== "object") return null;
  const schedule = value as Record<string, unknown>;
  return typeof schedule.scheduledDate === "string" && typeof schedule.scheduledTime === "string"
    ? { scheduledDate: schedule.scheduledDate, scheduledTime: schedule.scheduledTime }
    : null;
}

export function stampPreparedSchedule<T extends Record<string, unknown>>(draft: T) {
  return { ...draft, adminApprovedSchedule: {
    scheduledDate: draft.scheduledDate,
    scheduledTime: draft.scheduledTime,
  } };
}

/** Browser autosaves must not grant or move the admin's short-notice approval. */
export function preservePreparedSchedule(
  incoming: Record<string, unknown>,
  existing?: Pick<PreparedDraft, "prepared_by" | "draft"> | null,
) {
  const draft = { ...incoming };
  delete draft.adminApprovedSchedule;
  const approved = existing?.prepared_by ? preparedSchedule(existing.draft) : null;
  return approved ? { ...draft, adminApprovedSchedule: approved } : draft;
}

export const CUSTOM_DATES_ADMIN_ONLY_MESSAGE =
  "Custom visit dates are arranged by the Mundoria team. Choose weekly, fortnightly or monthly, or contact us to set up custom dates.";

/** Admin-prepared booking this customer is completing (any schedule). */
export function isPreparedForCustomer(row: PreparedDraft | null, customerId: string) {
  return Boolean(row?.prepared_by && !row.completed_at && row.user_id === customerId);
}

/** Customers can only book custom visit dates on a booking an admin prepared. */
export function customDatesNotAllowed(
  booking: { isRecurring?: boolean | null; recurrencePattern?: string | null },
  row: PreparedDraft | null,
  customerId: string,
) {
  return Boolean(booking.isRecurring) && booking.recurrencePattern === "custom" &&
    !isPreparedForCustomer(row, customerId);
}

export function isPreparedScheduleForCustomer(
  row: PreparedDraft | null,
  customerId: string,
  requested: Schedule,
) {
  if (!row?.prepared_by || row.completed_at || row.user_id !== customerId) return false;
  const approved = preparedSchedule(row.draft);
  return approved?.scheduledDate === requested.scheduledDate &&
    approved?.scheduledTime === requested.scheduledTime;
}

export function bookingNoticeError(
  schedule: Schedule,
  prepared: boolean,
  now = new Date(),
) {
  const hours = hoursFromNow(schedule.scheduledDate, schedule.scheduledTime, now);
  if (!Number.isFinite(hours) || hours <= 0) return "Choose a date and time in the future.";
  return !prepared && hours < BOOKING_MIN_LEAD_HOURS
    ? `Choose a time at least ${BOOKING_MIN_LEAD_HOURS} hours from now, or ask Mundoria to prepare an earlier booking for you.`
    : null;
}
