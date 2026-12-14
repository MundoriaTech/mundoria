import { operationsAction, paymentCheck } from "@/lib/zoho/booking-check";
import { activeServices, appointmentFields, workingAvailability } from "@/lib/zoho/cleaner-schedule";
import { isDeliverableEmail } from "@/lib/email/deliverable";
import { bookingStartUtc } from "@/lib/payments/uk-schedule";
import { ukDate, zohoDateTime } from "@/lib/zoho/mapping";
import type { CrmRecord } from "@/lib/zoho/crm-api";

// Supabase dynamic table queries have no generated row schema here. Every exported
// property is explicitly allowlisted below; arbitrary source keys are never spread.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SourceRow = Record<string, any>;
export type CrmEntity = "contact" | "booking" | "lead" | "draft";
export function internalAccount(email: string, role?: string) {
  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  const configured = (process.env.ZOHO_INTERNAL_EMAILS ?? "").toLowerCase().split(",").map(s => s.trim());
  const knownTest = email.trim().toLowerCase() === "test@test.com" || /^mundoria[-+_.]qa(?:[-+_.]|@)/i.test(email);
  return knownTest || role === "admin" || !isDeliverableEmail(email) || domain === "mundoria.co.uk" || domain.endsWith(".mundoria.co.uk") || configured.includes(email.toLowerCase());
}
export function consentFields(input: { optedIn: boolean; suppressed: boolean; capturedAt?: string | null }, remote?: CrmRecord | null) {
  // Remote unsubscribe is sticky. A general CRM Modified_Time is NOT reliable
  // evidence of when consent changed. Re-subscription requires explicit review
  // in the consent system; replaying an old platform opt-in cannot restore it.
  const allowed = input.optedIn && !input.suppressed && remote?.Email_Opt_Out !== true;
  return { Marketing_Consent: allowed, Email_Opt_Out: !allowed };
}
export const crmDate = (v: unknown) => typeof v === "string" && Number.isFinite(Date.parse(v)) ? ukDate(v) : undefined;
export const crmInstant = (v: unknown) => typeof v === "string" && Number.isFinite(Date.parse(v)) ? zohoDateTime(v) : undefined;

/** Only explicitly listed, operationally necessary data leaves the platform. */
export function contactSnapshot(p: SourceRow, extra: SourceRow, remote?: CrmRecord | null): CrmRecord {
  const words = String(p.full_name || "Mundoria user").trim().split(/\s+/);
  const cleaner = p.role === "cleaner";
  const c = extra.cleaner ?? {};
  const inactive = Boolean(p.deactivated_at) || ["suspended", "removed"].includes(c.status);
  const internal = internalAccount(p.email, p.role) || extra.internal === true;
  const completed: SourceRow[] = extra.completed ?? [];
  return {
    Mundoria_User_ID: p.id, Email: p.email, First_Name: words.slice(0, -1).join(" ") || undefined,
    Last_Name: words.at(-1), Phone: p.phone || undefined, User_Type: cleaner ? "Cleaner" : "Customer",
    Account_Status: inactive ? "Inactive" : extra.emailVerified === true ? "Verified" : extra.emailVerified === false ? "Unverified" : undefined,
    Signup_Date1: crmDate(p.created_at), Last_Login_Date: crmInstant(extra.lastLogin), Last_Activity_Date: crmDate(extra.lastLogin),
    Currency: "GBP", Is_Internal_Test: internal,
    ...consentFields({ optedIn: extra.consent?.granted === true && extra.consent?.basis === "opt_in",
      suppressed: inactive || internal || extra.lead?.do_not_contact === true || extra.lead?.status === "unsubscribed" }, remote),
    Complaint_Open: extra.complaintOpen === true,
    ...(cleaner ? {
      Cleaner_Stage: c.status === "certified" || c.status === "active" ? "Active" : c.status === "removed" ? "Rejected" : c.status === "suspended" ? "Suspended" : c.onboarding_complete || c.status === "in_training" ? "Screening" : "Applied",
      Onboarding_Status: c.status === "certified" || c.status === "active" ? "Completed" : c.onboarding_complete || c.application_reference ? "In Progress" : "Incomplete",
      Document_Verification_Status: extra.documentStatus,
      Signup_Date: crmDate(c.application_submitted_at),
      ...(extra.cleaner ? appointmentFields(c) : {}),
      Working_Availability: extra.availability ? workingAvailability(extra.availability, extra.absences) : undefined,
      Active_Cleaning_Services: extra.services ? activeServices(extra.services).join(", ") || null : undefined,
      Cleaner_Service_Area: extra.areas ? [...extra.areas].sort().join(", ").slice(0, 255) || null : undefined,
      Completed_Bookings: completed.length, Last_Completed_Booking_Date: crmDate(completed.at(-1)?.actual_end_time),
      Last_Job_Date: crmDate(extra.lastBooking?.scheduled_date),
      Cancelled_Bookings: extra.cancelledCount, Bookings_Accepted: extra.acceptedCount,
      First_Accepted_Booking_Date: crmDate(extra.firstAccepted),
      Total_Earnings: extra.totalEarnings, Payout_Status: extra.payoutStatus,
    } : {
      Completed_Bookings_Count: completed.length,
      First_Booking_Date: crmDate(extra.firstBooking?.created_at), Last_Booking_Date: crmDate(extra.lastBooking?.created_at),
      Booking_Status: extra.bookingStatus ?? "Never Booked",
      Customer_Lifecycle_Stage: completed.length > 1 ? "Repeat Customer" : completed.length ? "Active" : extra.lastBooking ? "First Booking" : "Registered",
      Lifetime_Value: completed.filter(b => b.payment_status === "released").reduce((sum, b) => sum + Number(b.amount_total ?? 0) / 100, 0),
      Mailing_Zip: extra.address?.postcode, Mailing_City: extra.address?.city,
    }),
  };
}
export function bookingStatus(b: SourceRow, accepted: boolean, paid = false) {
  if (b.status === "cancelled") return "Cancelled";
  if (b.status === "completed") return "Completed";
  if (["in_progress", "awaiting_customer_confirmation"].includes(b.status)) return "In Progress";
  if (b.cleaner_id && accepted && paid) return "Booking Confirmed";
  return b.cleaner_id ? "Cleaner Assigned" : "Booking Received";
}
export function bookingSnapshot(b: SourceRow, extra: SourceRow): CrmRecord {
  const check = paymentCheck(b,extra.terms,extra.receipt,extra.payer);
  const accepted = Boolean(b.cleaner_id && extra.acceptedAt);
  const status = bookingStatus(b, accepted, check.status === "Paid");
  const action = operationsAction(b, check, accepted, extra.response);
  const start = bookingStartUtc(b.scheduled_date, b.scheduled_start_time);
  // Preserve existing sales stages. Booking Status is the operational lifecycle;
  // Stage represents open / won / lost for the standard Deals reporting model.
  return {
    Booking_Reference: b.booking_reference, Deal_Name: `MUN-${b.id.replaceAll("-", "").slice(0, 6).toUpperCase()}`,
    Stage: status === "Cancelled" ? "Closed Lost" : status === "Completed" ? "Closed Won" : "Qualification",
    Booking_Status: status, Booking_Date: crmDate(b.created_at), Booking_Received_At: crmInstant(b.created_at),
    Scheduled_Cleaning_Date: start ? zohoDateTime(start) : undefined, Closing_Date: b.scheduled_date,
    Service_Type: extra.serviceName, Customer: extra.customerId ? { id: extra.customerId } : undefined,
    Contact_Name: extra.customerId ? { id: extra.customerId } : undefined,
    Assigned_Cleaner: extra.cleanerId ? { id: extra.cleanerId } : b.cleaner_id === null ? null : undefined,
    Booking_Source: extra.preparedByAdmin ? "Admin" : "Website", Booking_Channel: extra.preparedByAdmin ? "Admin" : "Web",
    UTM_Source: extra.lead?.utm_source, UTM_Medium: extra.lead?.utm_medium, UTM_Campaign: extra.lead?.utm_campaign,
    Currency: "GBP", Amount: b.amount_total == null ? undefined : Number(b.amount_total) / 100,
    Price_Quoted: b.amount_total == null ? undefined : Number(b.amount_total) / 100,
    Payment_Reference: b.stripe_payment_intent_id, Payment_Status: check.status, Payment_Check: check.reason,
    Operations_Action: action, Needs_Intervention: Boolean(action),
    Hours_Booked: b.estimated_duration_hours == null ? undefined : Number(b.estimated_duration_hours),
    Frequency: b.is_recurring ? ({ weekly: "Weekly", fortnightly: "Fortnightly", monthly: "Monthly" } as Record<string, string>)[b.recurrence_pattern] ?? "Other" : "One-off",
    Cancelled_By: extra.cancelledBy === "Admin" ? "Mundoria" : extra.cancelledBy, Cancelled_At: crmInstant(b.cancelled_at),
    // Never export free-text reasons, access codes, keys or private instructions.
    Cancellation_Reason: extra.cancellationCategory,
    Rescheduled_At: crmInstant(b.schedule_changed_at ?? extra.milestones?.Rescheduled_At),
    Review_Rating: extra.review?.overall_score == null ? undefined : Number(extra.review.overall_score),
    Review_Submitted_At: crmInstant(extra.review?.created_at), Started_At: crmInstant(b.actual_start_time),
    Completed_At: b.status === "completed" ? crmInstant(b.actual_end_time) : undefined,
    Payment_Taken_At: crmInstant(b.payment_captured_at), Cleaner_Accepted_At: accepted ? crmInstant(extra.acceptedAt) : b.cleaner_id === undefined ? undefined : null,
    Payout_Processing_At: crmInstant(extra.milestones?.Payout_Processing_At), Payout_Sent_At: crmInstant(extra.payoutSentAt),
    Postcode_Area: extra.postcode?.trim().split(/\s+/)[0], Is_Internal_Test: extra.internal === true,
  };
}
