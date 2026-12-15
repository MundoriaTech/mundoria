export const MAX_CUSTOM_FUTURE_VISITS = 24;

export type StandardVisitCadence = "weekly" | "fortnightly" | "monthly";

export function isStandardVisitCadence(pattern: unknown): pattern is StandardVisitCadence {
  return pattern === "weekly" || pattern === "fortnightly" || pattern === "monthly";
}

export type CustomVisitSchedule = {
  customRecurrenceDates?: string[];
  isRecurring: boolean;
  recurrencePattern: string | null;
  scheduledDate: string;
  serviceType: string | null;
};

export function customVisitDates(selection: CustomVisitSchedule) {
  return selection.recurrencePattern === "custom"
    ? [...(selection.customRecurrenceDates ?? [])].sort()
    : [];
}

export function customVisitDateIssue(selection: CustomVisitSchedule) {
  if (selection.recurrencePattern !== "custom") return null;
  if (!selection.isRecurring || selection.serviceType !== "regular") {
    return "Choose regular house cleaning to book a custom set of dates.";
  }

  const dates = customVisitDates(selection);
  if (dates.length === 0) return "Select at least one later visit on the calendar.";
  if (dates.length > MAX_CUSTOM_FUTURE_VISITS) return `Choose up to ${MAX_CUSTOM_FUTURE_VISITS} later visits.`;
  if (!selection.scheduledDate || dates[0] <= selection.scheduledDate || new Set(dates).size !== dates.length) {
    return "Choose different dates after your first visit.";
  }
  return null;
}
