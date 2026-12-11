import { isDeliverableEmail } from "@/lib/email/deliverable";
import { bookingStartUtc } from "@/lib/payments/uk-schedule";
import { ukDate, zohoDateTime } from "@/lib/zoho/mapping";
import type { CrmRecord } from "@/lib/zoho/crm-api";

export type SourceRow = Record<string, any>;
export type CrmEntity = "contact" | "booking" | "lead" | "draft";
export function internalAccount(email: string, role?: string) {
  const domain=email.toLowerCase().split('@')[1]??'';
  const configured=(process.env.ZOHO_INTERNAL_EMAILS??'').toLowerCase().split(',').map(s=>s.trim());
  return role==='admin' || !isDeliverableEmail(email) || domain==='mundoria.co.uk' || domain.endsWith('.mundoria.co.uk') || configured.includes(email.toLowerCase());
}
export function consentFields(input: { optedIn: boolean; suppressed: boolean; capturedAt?: string | null }, remote?: CrmRecord|null) {
  // A Campaigns/CRM unsubscribe wins over stale platform consent. A later,
  // explicitly recorded opt-in may restore permission; a daily replay cannot.
  const laterOptIn=Boolean(input.capturedAt && remote?.Modified_Time && Date.parse(input.capturedAt)>Date.parse(String(remote.Modified_Time)));
  const allowed=input.optedIn && !input.suppressed && (!remote?.Email_Opt_Out || laterOptIn);
  return {Marketing_Consent:allowed,Email_Opt_Out:!allowed};
}
const date=(value: unknown)=>typeof value==='string' && Number.isFinite(Date.parse(value)) ? ukDate(value) : undefined;
const instant=(value: unknown)=>typeof value==='string' && Number.isFinite(Date.parse(value)) ? zohoDateTime(value) : undefined;
export function contactSnapshot(p:SourceRow, extra:SourceRow, remote?:CrmRecord|null): CrmRecord {
  const words=String(p.full_name??'Mundoria user').trim().split(/\s+/);
  const cleaner=p.role==='cleaner'; const c=extra.cleaner??{};
  const inactive=Boolean(p.deactivated_at) || ['suspended','removed'].includes(c.status);
  const completed=extra.completed??[];
  return {
    Mundoria_User_ID:p.id, Email:p.email, First_Name:words.slice(0,-1).join(' ')||undefined, Last_Name:words.at(-1), Phone:p.phone||undefined,
    User_Type:cleaner?'Cleaner':'Customer', Account_Status:inactive?'Inactive':'Active', Signup_Date1:date(p.created_at),
    Last_Login_Date:instant(p.last_login_at), Last_Activity_Date:date(p.last_login_at),
    Currency:'GBP',
    ...consentFields({optedIn:extra.consent?.granted===true && extra.consent?.basis==='opt_in',capturedAt:extra.consent?.captured_at,suppressed:inactive||internalAccount(p.email,p.role)||extra.lead?.do_not_contact===true||extra.lead?.status==='unsubscribed'},remote),
    Completed_Bookings_Count:completed.length,
    First_Booking_Date:date(extra.firstBooking?.created_at), Last_Booking_Date:date(extra.lastBooking?.created_at),
    Complaint_Open:extra.complaintOpen===true,
    ...(cleaner ? {
      Cleaner_Stage:c.status==='certified'?'Active Cleaner':c.status==='removed'?'Rejected':c.onboarding_complete?'Application Submitted':'Account Created',
      Onboarding_Status:c.status==='certified'?'Completed':c.onboarding_complete?'In Progress':'Not Started',
      Document_Verification_Status:extra.documentStatus,
      Cleaner_Service_Area:extra.areas?.join(', ').slice(0,255)||undefined,
      Payout_Status:extra.payoutStatus,
    } : {
      Customer_Lifecycle_Stage:completed.length?'Active Customer':extra.lastBooking?'First Booking':'Registered',
      Lifetime_Value:completed.filter((b:SourceRow)=>b.payment_status==='released').reduce((sum:number,b:SourceRow)=>sum+Number(b.amount_total??0)/100,0),
      Mailing_Zip:extra.address?.postcode, Mailing_City:extra.address?.city,
    }),
  };
}
export function bookingSnapshot(b:SourceRow, extra:SourceRow): CrmRecord {
  const accepted=Boolean(extra.acceptedAt);
  const stage=b.status==='cancelled'?'Cancelled':b.status==='completed'?'Completed':
    ['in_progress','awaiting_customer_confirmation'].includes(b.status)?'In Progress':accepted?'Cleaner Confirmed':'Booking Received';
  const payment=b.payment_status==='released'?'Paid':b.payment_status==='refunded'?'Refunded':b.payment_status==='held'?'Card Authorised':b.payment_preauth_failed_at||b.payment_capture_failed_at?'Failed':'Pending';
  const start=bookingStartUtc(b.scheduled_date,b.scheduled_start_time);
  return {
    Booking_Reference:b.booking_reference, Deal_Name:`MUN-${b.id.replaceAll('-','').slice(0,6).toUpperCase()}`,
    Stage:stage, Booking_Status:stage, Booking_Date:date(b.created_at), Booking_Received_At:instant(b.created_at),
    Scheduled_Cleaning_Date:start?zohoDateTime(start):undefined, Closing_Date:b.scheduled_date,
    Service_Type:extra.serviceName, Customer:extra.customerId?{id:extra.customerId}:undefined,
    Contact_Name:extra.customerId?{id:extra.customerId}:undefined, Assigned_Cleaner:accepted&&extra.cleanerId?{id:extra.cleanerId}:undefined,
    Booking_Source:b.created_by_admin?'Admin':'Website', Booking_Channel:b.created_by_admin?'Admin':'Website',
    UTM_Source:extra.lead?.utm_source, UTM_Medium:extra.lead?.utm_medium, UTM_Campaign:extra.lead?.utm_campaign,
    Currency:'GBP', Amount:b.amount_total==null?undefined:Number(b.amount_total)/100,
    Price_Quoted:b.amount_total==null?undefined:Number(b.amount_total)/100,
    Payment_Reference:b.stripe_payment_intent_id, Payment_Status:payment,
    Hours_Booked:b.estimated_duration_hours==null?undefined:Number(b.estimated_duration_hours),
    Frequency:b.is_recurring ? ({weekly:'Weekly',fortnightly:'Fortnightly',monthly:'Monthly'} as Record<string,string>)[b.recurrence_pattern] : 'One-off',
    Cancelled_By:extra.cancelledBy, Cancelled_At:instant(b.cancelled_at),
    // Free-text cancellation reasons can contain health/access information.
    // Only structured reason codes explicitly mapped by the source may leave.
    Cancellation_Reason:extra.cancellationCategory,
    Rescheduled_At:instant(b.schedule_changed_at), Review_Score:extra.review?.overall_score==null?undefined:Math.round(Number(extra.review.overall_score)),
    Review_Submitted_At:instant(extra.review?.created_at), Started_At:instant(b.actual_start_time),
    Completed_At:b.status==='completed'?instant(b.actual_end_time):undefined,
    Payment_Taken_At:instant(b.payment_captured_at), Cleaner_Accepted_At:instant(extra.acceptedAt),
    Postcode_Area:extra.postcode?.trim().split(/\s+/)[0], Is_Internal_Test:extra.internal===true,
    ...extra.milestones,
  };
}
