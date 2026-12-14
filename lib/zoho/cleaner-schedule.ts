import { formatServiceName } from "@/lib/customer/services";
import { RECRUIT_CALL_STATUS, zohoDateTime } from "@/lib/zoho/mapping";
import type { ServiceType } from "@/types/customer";

const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
type Slot = {
  day_of_week: number;
  start_time: string | null;
  end_time: string | null;
  is_available: boolean | null;
};
type Absence = { starts_on: string; ends_on: string };
type Application = {
  interview_status?: string;
  interview_scheduled_at?: string | null;
  application_reference?: string | null;
};

// Weekly times are UK wall times. Only actual appointment instants go through UTC.
// Never copy diary titles, reasons for time off or document links into CRM.
export function workingAvailability(slots: Slot[], absences: Absence[] = []) {
  const times = slots
    .filter(
      (s) =>
        s.is_available === true &&
        days[s.day_of_week] &&
        s.start_time &&
        s.end_time,
    )
    .sort(
      (a, b) =>
        ((a.day_of_week + 6) % 7) - ((b.day_of_week + 6) % 7) ||
        a.start_time!.localeCompare(b.start_time!) ||
        a.end_time!.localeCompare(b.end_time!),
    )
    .map(
      (s) =>
        `${days[s.day_of_week]} ${s.start_time!.slice(0, 5)}–${s.end_time!.slice(0, 5)}`,
    );
  const unavailable = absences
    .map((a) =>
      a.starts_on === a.ends_on
        ? a.starts_on
        : `${a.starts_on} to ${a.ends_on}`,
    )
    .sort();
  const lines = [
    ...(unavailable.length
      ? [`Unavailable on ${Array.from(new Set(unavailable)).join(", ")}`]
      : []),
    ...Array.from(new Set(times)),
  ];
  const text = lines.join("; ");
  return text.length > 2000
    ? "Check the full schedule in Mundoria. The available hours exceed this field."
    : text || null;
}

export function activeServices(services: string[]) {
  return Array.from(
    new Set(
      services.map((service) => formatServiceName(service as ServiceType)),
    ),
  ).sort();
}

export function appointmentFields(c: Application) {
  const finished = c.interview_status === "completed";
  const failed = c.interview_status === "failed";
  const slot =
    c.interview_scheduled_at && c.interview_status !== "not_started"
      ? c.interview_scheduled_at
      : null;
  return {
    Application_Reference: c.application_reference || undefined,
    Onboarding_Call_At: slot ? zohoDateTime(slot) : null,
    Onboarding_Call_Status: finished
      ? RECRUIT_CALL_STATUS.completed
      : failed
        ? RECRUIT_CALL_STATUS.reviewRequired
        : slot
          ? RECRUIT_CALL_STATUS.scheduled
          : RECRUIT_CALL_STATUS.notScheduled,
  };
}
