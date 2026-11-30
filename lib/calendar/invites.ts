import { buildIcs, type CalendarInvite } from "@/lib/calendar/ics";
import { bookingServiceName } from "@/lib/customer/services";
import { bookingStartUtc } from "@/lib/payments/uk-schedule";
import { createAdminClient } from "@/lib/supabase/admin";

export type CalendarAudience = "customer" | "cleaner";
export type CalendarRequest =
  | { audience: CalendarAudience; bookingId: string; kind: "booking"; method: "REQUEST" | "CANCEL" }
  | { cleanerId: string; host: boolean; kind: "interview"; method: "REQUEST" | "CANCEL"; startsAt: string };

export type CalendarAttachment = { content: string; contentType: string; filename: string };

/** Booking emails that carry a calendar invite, keyed by template. */
const BOOKING_TEMPLATES: Record<string, { audience: CalendarAudience; method: "REQUEST" | "CANCEL" }> = {
  "cleaner.job_accepted": { audience: "cleaner", method: "REQUEST" },
  "cleaner.job_cancelled": { audience: "cleaner", method: "CANCEL" },
  "customer.booking_cancelled": { audience: "customer", method: "CANCEL" },
  "customer.booking_confirmed": { audience: "customer", method: "REQUEST" },
  "customer.booking_requested": { audience: "customer", method: "REQUEST" },
  "customer.cleaner_matched": { audience: "customer", method: "REQUEST" },
  "customer.no_cleaner_found": { audience: "customer", method: "CANCEL" },
  "customer.session_confirmed": { audience: "customer", method: "REQUEST" },
};

/** The invite a booking email should carry, worked out from its template and data. */
export function calendarForTemplate(template: string, data: Record<string, unknown>): CalendarRequest | null {
  const match = BOOKING_TEMPLATES[template];
  const bookingId = data.bookingId ?? data.booking_id;
  if (!match || typeof bookingId !== "string" || !/^[0-9a-f-]{36}$/i.test(bookingId)) return null;
  return { ...match, bookingId, kind: "booking" };
}

function appUrl() {
  return (process.env.NEXT_PUBLIC_APP_URL ?? "https://www.mundoria.co.uk").replace(/\/$/, "");
}

function organizer() {
  return {
    organizerEmail: process.env.SUPPORT_EMAIL?.trim() || "hello@mundoria.co.uk",
    organizerName: "Mundoria",
  };
}

const one = <T,>(value: T | T[] | null | undefined) => (Array.isArray(value) ? (value[0] ?? null) : (value ?? null));

async function bookingInvite(
  request: Extract<CalendarRequest, { kind: "booking" }>,
  to: string,
): Promise<CalendarInvite | null> {
  const { data } = await createAdminClient()
    .from("bookings")
    .select(
      "id,scheduled_date,scheduled_start_time,estimated_duration_hours,service_type,is_recurring,address:addresses(address_line_1,address_line_2,city,postcode),customer:profiles!bookings_customer_id_fkey(full_name),cleaner:profiles!bookings_cleaner_id_fkey(full_name)",
    )
    .eq("id", request.bookingId)
    .maybeSingle();
  if (!data?.scheduled_date || !data.scheduled_start_time) return null;
  const start = bookingStartUtc(String(data.scheduled_date), String(data.scheduled_start_time));
  if (!start) return null;
  const hours = Math.max(0.5, Number(data.estimated_duration_hours ?? 2));
  const end = new Date(start.getTime() + hours * 60 * 60 * 1000);
  const address = one(data.address as unknown) as Record<string, string | null> | null;
  const customer = one(data.customer as unknown) as { full_name?: string | null } | null;
  const cleaner = one(data.cleaner as unknown) as { full_name?: string | null } | null;
  const first = (name?: string | null) => name?.trim().split(/\s+/)[0] ?? null;
  const service = bookingServiceName(data as { is_recurring?: boolean | null; service_type: string });
  // Address lines often repeat the area and postcode; keep each part once.
  const seen = new Set<string>();
  const location = [address?.address_line_1, address?.address_line_2, address?.city, address?.postcode]
    .filter(Boolean)
    .flatMap((part) => String(part).split(","))
    .map((part) => part.trim())
    .filter((part) => {
      const key = part.toLowerCase().replace(/\s+/g, "");
      if (!part || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join(", ");
  const isCleaner = request.audience === "cleaner";
  const url = isCleaner ? `${appUrl()}/cleaner/job/${data.id}` : `${appUrl()}/booking/${data.id}`;
  const summary = isCleaner
    ? `Mundoria job: ${service}${address?.postcode ? ` (${address.postcode})` : ""}`
    : `Mundoria clean${first(cleaner?.full_name) ? ` with ${first(cleaner?.full_name)}` : ""}`;
  const description = [
    `${service}, ${hours} hour${hours === 1 ? "" : "s"}.`,
    isCleaner
      ? `Customer: ${first(customer?.full_name) ?? "see the job"}. Check the job in the app for access notes before you go.`
      : "Manage, reschedule or message your cleaner from your booking.",
    url,
  ].join("\n");
  return {
    ...organizer(),
    attendeeEmail: to,
    attendeeName: isCleaner ? cleaner?.full_name : customer?.full_name,
    description,
    end,
    location,
    method: request.method,
    start,
    summary,
    uid: `booking-${data.id}-${request.audience}@mundoria.co.uk`,
    url,
  };
}

async function interviewInvite(
  request: Extract<CalendarRequest, { kind: "interview" }>,
  to: string,
): Promise<CalendarInvite | null> {
  const start = new Date(request.startsAt);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const { data: person } = await createAdminClient()
    .from("profiles")
    .select("full_name,phone")
    .eq("id", request.cleanerId)
    .maybeSingle();
  const meeting = process.env.INTERVIEW_MEETING_URL?.trim() || null;
  const name = person?.full_name?.trim() || "the applicant";
  const description = request.host
    ? [
        `30-minute onboarding call with ${name}.`,
        meeting ? `Join: ${meeting}` : person?.phone ? `Call them on ${person.phone}.` : null,
        "Review their documents before the call:",
        `${appUrl()}/admin/cleaners/${request.cleanerId}`,
      ]
    : [
        "Your 30-minute Mundoria onboarding call.",
        meeting ? `Join: ${meeting}` : "We'll call you on the phone number in your application.",
        `${appUrl()}/cleaner/dashboard`,
      ];
  return {
    ...organizer(),
    attendeeEmail: to,
    attendeeName: request.host ? null : person?.full_name,
    description: description.filter(Boolean).join("\n"),
    end,
    location: meeting,
    method: request.method,
    start,
    summary: request.host ? `Mundoria onboarding call: ${name}` : "Mundoria onboarding call",
    uid: `interview-${request.cleanerId}-${request.host ? "host" : "cleaner"}@mundoria.co.uk`,
    url: meeting,
  };
}

/** The .ics attachment for an email, or null if the event can't be built. */
export async function calendarAttachment(request: CalendarRequest, to: string): Promise<CalendarAttachment | null> {
  const invite = request.kind === "booking" ? await bookingInvite(request, to) : await interviewInvite(request, to);
  if (!invite) return null;
  return {
    content: buildIcs(invite),
    contentType: `text/calendar; charset=utf-8; method=${invite.method}`,
    filename: invite.method === "CANCEL" ? "cancelled.ics" : "invite.ics",
  };
}
