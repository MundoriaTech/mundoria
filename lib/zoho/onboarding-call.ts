import { createAdminClient } from "@/lib/supabase/admin";
import { ZohoPermanentError, zohoFetch, zohoOrigin } from "@/lib/zoho/http";
import { maySyncZohoEmail } from "@/lib/zoho/preview";

const timeZone = "Europe/London";
type Call = {
  booking_id: string | null;
  starts_at: string | null;
  pending_action: string | null;
};
type Applicant = {
  interview_scheduled_at: string | null;
  interview_status: string;
  onboarding_complete: boolean;
};
type Action = "create" | "cancel" | "reschedule" | "completed";
type Person = { full_name: string; email: string; phone: string | null };

export function bookingsReady() {
  return (
    process.env.ZOHO_BOOKINGS_ENABLED === "true" &&
    [
      "CLIENT_ID",
      "CLIENT_SECRET",
      "REFRESH_TOKEN",
      "ACCOUNTS_URL",
      "API_DOMAIN",
      "STAFF_ID",
      "SERVICE_ID",
    ].every((k) => Boolean(process.env[`ZOHO_BOOKINGS_${k}`]?.trim()))
  );
}

export function ukBookingTime(iso: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const part = (key: string) => parts.find((p) => p.type === key)!.value;
  const month = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ][Number(part("month")) - 1];
  return `${part("day")}-${month}-${part("year")} ${part("hour")}:${part("minute")}:${part("second")}`;
}

export function callAction(
  c: Applicant,
  prior: Call | null,
  now = Date.now(),
): Action | null {
  if (prior?.pending_action)
    throw new ZohoPermanentError("BOOKINGS_CHECK_PREVIOUS_RESULT");
  if (c.interview_status === "completed")
    return prior?.booking_id && prior.starts_at ? "completed" : null;
  if (c.interview_status === "failed") return null; // Never infer a no-show or hiring decision.
  const date = c.interview_scheduled_at;
  if (!date || !c.onboarding_complete || c.interview_status !== "awaiting")
    return prior?.booking_id && prior.starts_at ? "cancel" : null;
  if (prior?.starts_at && Date.parse(prior.starts_at) === Date.parse(date))
    return null;
  if (!Number.isFinite(Date.parse(date)) || Date.parse(date) <= now)
    throw new ZohoPermanentError("BOOKINGS_CHECK_PAST_SLOT");
  return prior?.booking_id && prior.starts_at ? "reschedule" : "create";
}

async function accessToken() {
  const origin = zohoOrigin(
    process.env.ZOHO_BOOKINGS_ACCOUNTS_URL!,
    "accounts",
  );
  const response = await zohoFetch(`${origin}/oauth/v2/token`, {
    method: "POST",
    body: new URLSearchParams({
      client_id: process.env.ZOHO_BOOKINGS_CLIENT_ID!,
      client_secret: process.env.ZOHO_BOOKINGS_CLIENT_SECRET!,
      refresh_token: process.env.ZOHO_BOOKINGS_REFRESH_TOKEN!,
      grant_type: "refresh_token",
    }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.access_token)
    throw new Error("BOOKINGS_TOKEN_UNAVAILABLE");
  return result.access_token as string;
}

export function appointmentRequest(
  action: Action,
  starts: string | null,
  id: string | null,
  person: Person,
) {
  const body = new FormData();
  if (action === "create") {
    body.set("staff_id", process.env.ZOHO_BOOKINGS_STAFF_ID!);
    body.set("service_id", process.env.ZOHO_BOOKINGS_SERVICE_ID!);
    body.set("from_time", ukBookingTime(starts!));
    body.set("timezone", timeZone);
    body.set(
      "customer_details",
      JSON.stringify({
        name: person.full_name,
        email: person.email,
        phone_number: person.phone || undefined,
      }),
    );
    return { path: "appointment", body };
  }
  if (!id) throw new ZohoPermanentError("BOOKINGS_MISSING_LINK");
  body.set("booking_id", id);
  if (action === "reschedule") {
    body.set("start_time", ukBookingTime(starts!));
    return { path: "rescheduleappointment", body };
  }
  body.set("action", action);
  return { path: "updateappointment", body };
}

export async function syncOnboardingCall(cleanerId: string) {
  if (!bookingsReady()) throw new ZohoPermanentError("BOOKINGS_DISABLED");
  const db = createAdminClient();
  const [profile, application, link] = await Promise.all([
    db
      .from("profiles")
      .select("email,full_name,phone,role")
      .eq("id", cleanerId)
      .maybeSingle(),
    db
      .from("cleaner_profiles")
      .select("interview_scheduled_at,interview_status,onboarding_complete")
      .eq("id", cleanerId)
      .maybeSingle(),
    db
      .from("zoho_onboarding_calls")
      .select("booking_id,starts_at,pending_action,changed_at")
      .eq("cleaner_id", cleanerId)
      .maybeSingle(),
  ]);
  if (profile.error || application.error || link.error)
    throw new Error("BOOKINGS_SOURCE_READ_FAILED");
  const person = profile.data,
    source = application.data,
    prior = link.data;
  if (
    !source ||
    !person?.email ||
    person.role !== "cleaner" ||
    !maySyncZohoEmail(person.email)
  )
    return;
  const action = callAction(source, prior);
  if (!action) return;
  const starts =
    action === "cancel" || action === "completed"
      ? null
      : source.interview_scheduled_at;
  const { path, body } = appointmentRequest(
    action,
    starts,
    prior?.booking_id,
    person,
  );
  const domain = zohoOrigin(process.env.ZOHO_BOOKINGS_API_DOMAIN!, "crm");
  const token = await accessToken();
  // Claim before the first side effect. A network timeout can mean the provider
  // already created the appointment, so ambiguous responses require review.
  const pending = {
    pending_action: action,
    changed_at: new Date().toISOString(),
  };
  const claim = await (
    prior
      ? db
          .from("zoho_onboarding_calls")
          .update(pending)
          .eq("cleaner_id", cleanerId)
          .eq("changed_at", prior.changed_at)
          .is("pending_action", null)
      : db
          .from("zoho_onboarding_calls")
          .insert({ cleaner_id: cleanerId, ...pending })
  )
    .select("cleaner_id")
    .maybeSingle();
  if (claim.error || !claim.data) throw new Error("BOOKINGS_CLAIM_FAILED");
  let response;
  try {
    response = await zohoFetch(`${domain}/bookings/v1/json/${path}`, {
      method: "POST",
      headers: { Authorization: `Zoho-oauthtoken ${token}` },
      body,
    });
  } catch {
    throw new ZohoPermanentError("BOOKINGS_CHECK_PREVIOUS_RESULT");
  }
  const result = (await response.json().catch(() => null))?.response;
  const value = result?.returnvalue;
  const id = value?.booking_id;
  if (
    !response.ok ||
    result?.status !== "success" ||
    !value ||
    (action === "create" && (!id || typeof id !== "string")) ||
    (action !== "create" && id && id !== prior?.booking_id) ||
    (starts &&
      ((value.start_time && value.start_time !== ukBookingTime(starts)) ||
        (value.staff_id &&
          value.staff_id !== process.env.ZOHO_BOOKINGS_STAFF_ID) ||
        (value.service_id &&
          value.service_id !== process.env.ZOHO_BOOKINGS_SERVICE_ID)))
  ) {
    throw new ZohoPermanentError("BOOKINGS_CHECK_PREVIOUS_RESULT");
  }
  const finish = await db
    .from("zoho_onboarding_calls")
    .update({
      booking_id: id ?? prior?.booking_id,
      starts_at: starts,
      pending_action: null,
      changed_at: new Date().toISOString(),
    })
    .eq("cleaner_id", cleanerId)
    .eq("pending_action", action)
    .eq("changed_at", pending.changed_at)
    .select("cleaner_id")
    .maybeSingle();
  if (finish.error || !finish.data)
    throw new ZohoPermanentError("BOOKINGS_CHECK_PREVIOUS_RESULT");
}
