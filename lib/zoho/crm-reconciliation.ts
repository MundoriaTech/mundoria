import { readReceipt } from "@/lib/zoho/payment-receipt";
import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { bookingServiceName } from "@/lib/customer/services";
import { maySyncZohoEmail } from "@/lib/zoho/preview";
import { ZohoPermanentError } from "@/lib/zoho/http";
import { changedCrmFields, CrmRetryError, crmRequest, crmSchema, findCrmByKey, SILENT_WRITE, validateCrmRecord, type CrmModule, type CrmRecord } from "@/lib/zoho/crm-api";
import { bookingSnapshot, bookingStatus, contactSnapshot, internalAccount, type CrmEntity, type SourceRow } from "@/lib/zoho/crm-snapshot";
import { CRM_ENQUIRY_STATUS, CRM_ENQUIRY_TYPE, CRM_USER_TYPE, ukDate } from "@/lib/zoho/mapping";

export function crmReconciliationEnabled() { return process.env.ZOHO_CRM_RECONCILIATION_ENABLED==='true'; }
function check<T>(result:{data:T;error:unknown}, label:string):T { if(result.error) throw new Error(`CRM_SOURCE_${label}`); return result.data; }
export async function enqueueCrmRecord(entityType:CrmEntity,entityId:string) {
  const result=await createAdminClient().rpc('enqueue_crm_record',{p_type:entityType,p_id:entityId});
  check(result,'QUEUE');
}
export async function enqueueDailyCrmPage() {
  if(!crmReconciliationEnabled()) return {enabled:false};
  // Do not add 100 backfill jobs per tick to a worker draining at most 30.
  const db = createAdminClient();
  const pending = await db.from('zoho_sync_jobs').select('id',{head:true,count:'exact'})
    .eq('kind','crm_record').is('failed_at',null).is('completed_at',null).lte('next_attempt_at',new Date().toISOString());
  if (pending.error) throw new Error('CRM_SOURCE_QUEUE_DEPTH');
  const room = 20 - (pending.count ?? 0);
  if (room <= 0) return {enabled:true,waitingForQueue:true};
  return check(await db.rpc('enqueue_daily_crm_page',{p_limit:room}),'RECONCILIATION');
}
async function allRows(table:string,columns:string,field:string,value:string) {
  const admin=createAdminClient(); const rows:SourceRow[]=[];
  for(let from=0;;from+=500) {
    const page=check(await admin.from(table).select(columns).eq(field,value).order('id').range(from,from+499),'PAGINATION') as unknown as SourceRow[];
    rows.push(...page); if(page.length<500) return rows;
  }
}
async function leadFor(p:SourceRow) {
  const db=createAdminClient();
  const byId=check(await db.from('leads').select('id,email,do_not_contact,status,utm_source,utm_medium,utm_campaign').eq('profile_id',p.id).limit(1).maybeSingle(),'LEAD');
  return byId??check(await db.from('leads').select('id,email,do_not_contact,status,utm_source,utm_medium,utm_campaign').eq('email',p.email).maybeSingle(),'LEAD');
}
async function getRemote(module:CrmModule,key:string,id:string,email?:string) {
  if (!id) throw new ZohoPermanentError('CRM_EMPTY_IDENTITY');
  const schema=await crmSchema(module);
  if(!schema.fields.get(key)?.unique) throw new ZohoPermanentError(`CRM_KEY_NOT_UNIQUE_${key}`);
  let remote=await findCrmByKey(module,key,id);
  if(!remote&&email) {
    const match=await findCrmByKey(module,'Email',email);
    if(match?.[key] && match[key]!==id) throw new ZohoPermanentError('CRM_EMAIL_IDENTITY_CONFLICT');
    remote=match;
  }
  return {schema,remote};
}
async function saveRecord(entityType:CrmEntity,entityId:string,module:CrmModule,key:string,desired:CrmRecord,remote:CrmRecord|null,layout?:string) {
  const schema=await crmSchema(module); const record=validateCrmRecord(schema,desired,layout);
  const changed=remote?changedCrmFields(record,remote):record;
  let id=remote?.id;
  let outcome='skipped';
  if(!remote || Object.keys(changed).length) {
    const result=remote
      ?await crmRequest(`/${module}/${id}`,'PUT',{data:[changed],...SILENT_WRITE},false,typeof remote.Modified_Time==='string'?remote.Modified_Time:undefined)
      :await crmRequest(`/${module}/upsert`,'POST',{data:[record],duplicate_check_fields:[key],...SILENT_WRITE});
    if (result.data?.[0]?.status !== 'success') throw new Error('CRM_INVALID_WRITE_RESPONSE');
    id=result.data?.[0]?.details?.id??id;
    if(!id) throw new Error('CRM_NO_RECORD_ID');
    outcome=remote?'updated':result.data?.[0]?.action==='update'?'updated':'created';
  }
  const now=new Date().toISOString();
  check(await createAdminClient().from('zoho_crm_records').upsert({entity_type:entityType,entity_id:entityId,zoho_id:id,
    fingerprint:createHash('sha256').update(JSON.stringify(record)).digest('hex'),last_synced_at:now,last_checked_at:now,outcome,error_code:null,
    ...(module !== 'Deals' ? {marketing_suppressed:record.Email_Opt_Out===true || remote?.Email_Opt_Out===true} : {})},
    {onConflict:'entity_type,entity_id'}),'CHECKPOINT');
  return {id:id!,outcome};
}
export async function syncCrmEntity(entityType: CrmEntity, entityId: string): Promise<{id?: string; outcome: string}> {
  const db = createAdminClient();
  try {
    const result = await syncEntity(entityType, entityId);
    check(await db.from('zoho_crm_records').upsert({entity_type: entityType, entity_id: entityId,
      last_checked_at: new Date().toISOString(), outcome: result.outcome, error_code: null}, {onConflict: 'entity_type,entity_id'}), 'STATE_RESULT');
    check(await db.from('zoho_crm_sync_log').insert({entity_type:entityType, entity_id:entityId, outcome:result.outcome}), 'LOG');
    return result;
  } catch (error) {
    const code = error instanceof Error && /^CRM_[A-Za-z0-9_]+$/.test(error.message) ? error.message : 'CRM_SYNC_FAILED';
    await db.from('zoho_crm_records').upsert({entity_type:entityType,entity_id:entityId,last_checked_at:new Date().toISOString(),outcome:'failed',error_code:code},{onConflict:'entity_type,entity_id'});
    await db.from('zoho_crm_sync_log').insert({entity_type:entityType,entity_id:entityId,outcome:'failed',error_code:code});
    throw error;
  }
}
async function syncEntity(entityType:CrmEntity,entityId:string):Promise<{id?:string;outcome:string}> {
  const db=createAdminClient();
  const state=check(await db.from('zoho_crm_records').select('zoho_id,deleted_at,milestones').eq('entity_type',entityType).eq('entity_id',entityId).maybeSingle(),'STATE');
  if(state?.deleted_at) {
    if(state.zoho_id&&entityType==='contact') await crmRequest(`/Contacts/${state.zoho_id}`,'PUT',{data:[{Email_Opt_Out:true,Marketing_Consent:false,Account_Status:'Inactive'}],...SILENT_WRITE});
    check(await db.from('zoho_crm_records').update({outcome:'deleted_source_preserved',last_checked_at:new Date().toISOString(),error_code:null}).eq('entity_type',entityType).eq('entity_id',entityId),'TOMBSTONE');
    return {id:state.zoho_id??undefined,outcome:'deleted_source_preserved'};
  }
  if(entityType==='contact') {
    const p=check(await db.from('profiles').select('id,email,full_name,phone,role,created_at,deactivated_at').eq('id',entityId).maybeSingle(),'CONTACT');
    if(!p) return {outcome:'missing_source'};
    if(!['customer','cleaner'].includes(p.role)) {
      if (state?.zoho_id) await crmRequest(`/Contacts/${state.zoho_id}`,'PUT',{data:[{Email_Opt_Out:true,Marketing_Consent:false,Is_Internal_Test:true}],...SILENT_WRITE});
      return {outcome:'excluded_role'};
    }
    if(!maySyncZohoEmail(p.email)) return {outcome:'excluded_preview_or_test'};
    const {remote}=await getRemote('Contacts','Mundoria_User_ID',p.id,p.email);
    const identity = check(await db.rpc('crm_account_metadata',{p_id:p.id}),'IDENTITY') ?? {};
    const lead=await leadFor(p);
    const consent=lead?check(await db.from('lead_consents').select('granted,basis,captured_at').eq('lead_id',lead.id).eq('channel','email').in('basis',['opt_in','withdrawn']).order('captured_at',{ascending:false}).limit(1).maybeSingle(),'CONSENT'):null;
    const bookings=await allRows('bookings','id,created_at,status,payment_status,amount_total,scheduled_date,actual_end_time,cleaner_id',p.role==='cleaner'?'cleaner_id':'customer_id',p.id);
    bookings.sort((a,b)=>a.created_at.localeCompare(b.created_at));
    const cleaner=p.role==='cleaner'?check(await db.from('cleaner_profiles').select('status,onboarding_complete,id_document_status,right_to_work_status,dbs_document_status,insurance_status,utr_document_status,headshot_status,interview_status,interview_scheduled_at,skills_exam_passed,dbs_verified,insurance_expiry_date,right_to_work_expires_on,application_reference').eq('id',p.id).maybeSingle(),'CLEANER'):null;
    const [areas, slots, absences, services] = p.role === 'cleaner' ? await Promise.all([
      allRows('cleaner_working_areas','id,postcode_prefix','cleaner_id',p.id),
      allRows('cleaner_availability','id,day_of_week,start_time,end_time,is_available','cleaner_id',p.id),
      allRows('cleaner_absences','id,starts_on,ends_on','cleaner_id',p.id),
      allRows('cleaner_services','id,service_type,is_active','cleaner_id',p.id),
    ]) : [[], [], [], []];
    const address=check(await db.from('addresses').select('postcode,city').eq('customer_id',p.id).order('is_default',{ascending:false}).limit(1).maybeSingle(),'ADDRESS');
    const complaints=check(await db.from('support_cases').select('id').eq(p.role==='cleaner'?'cleaner_id':'customer_id',p.id).in('status',['open','pending_customer','pending_internal']).limit(1),'COMPLAINTS');
    const docStates=cleaner?['id_document_status','right_to_work_status','headshot_status','utr_document_status','dbs_document_status','insurance_status'].map(k=>(cleaner as SourceRow)[k]):[];
    const accepted = p.role === 'cleaner' ? await allRows('cleaner_job_responses','id,response,responded_at','cleaner_id',p.id) : [];
    const approvedResponses = accepted.filter(r => r.response === 'accepted' && r.responded_at).sort((a,b) => a.responded_at.localeCompare(b.responded_at));
    const payouts = p.role === 'cleaner' ? await allRows('payouts','id,status,net_amount,created_at','cleaner_id',p.id) : [];
    payouts.sort((a,b) => a.created_at.localeCompare(b.created_at));
    const lastPayout = payouts.at(-1);
    const latest = bookings.at(-1);
    const latestAcceptance = latest?.cleaner_id ? check(await db.from('cleaner_job_responses').select('responded_at').eq('booking_id',latest.id).eq('cleaner_id',latest.cleaner_id).eq('response','accepted').maybeSingle(),'LATEST_ACCEPTANCE') : null;
    const today = ukDate(new Date().toISOString());
    const documentsCurrent = ![cleaner?.insurance_expiry_date,cleaner?.right_to_work_expires_on].some(date => date && date < today);
    const documentsApproved = docStates.length > 0 && docStates.every(v => v === 'verified') && cleaner?.dbs_verified === true && documentsCurrent;
    const latestDraft = p.role === 'customer' ? check(await db.from('booking_drafts').select('id,updated_at,completed_booking_id').eq('user_id',p.id).is('completed_booking_id',null).order('updated_at',{ascending:false}).limit(1).maybeSingle(),'LATEST_DRAFT') : null;
    const abandoned = latestDraft && Date.now()-Date.parse(latestDraft.updated_at)>24*60*60_000 && (!latest || latest.created_at < latestDraft.updated_at);

    const desired=contactSnapshot(p,{...identity,lead,consent,cleaner,
      availability:slots,absences:absences.filter(a=>a.ends_on>=today),services:services.filter(s=>s.is_active).map(s=>s.service_type),
      areas:areas.map(a=>a.postcode_prefix).filter(Boolean),address,
      completed:bookings.filter(b=>b.status==='completed').sort((a,b)=>String(a.actual_end_time ?? '').localeCompare(String(b.actual_end_time ?? ''))),firstBooking:bookings[0],lastBooking:bookings.at(-1),complaintOpen:(complaints??[]).length>0,
      documentStatus:docStates.length ? documentsApproved ?'Approved':docStates.some(v=>v==='rejected')?'Rejected':docStates.every(v=>['uploaded','submitted','verified'].includes(v)) && documentsCurrent?'Submitted':'Pending' : undefined,
      cancelledCount:bookings.filter(b=>b.status==='cancelled').length, acceptedCount:approvedResponses.length,firstAccepted:approvedResponses[0]?.responded_at,
      payoutStatus:lastPayout?({pending:'Pending',processing:'Processing',paid:'Paid',failed:'On Hold'} as Record<string,string>)[lastPayout.status]:undefined,
      totalEarnings:payouts.filter(x=>x.status==='paid').reduce((n,x)=>n+Number(x.net_amount)/100,0),
      bookingStatus:abandoned?'Abandoned':latest?bookingStatus(latest,Boolean(latestAcceptance?.responded_at)):undefined},remote);
    // Internal accounts never enter the marketing audience, even if somebody
    // ticked a consent box. An existing Contact is suppressed, not deleted.
    return saveRecord(entityType,entityId,'Contacts','Mundoria_User_ID',desired,remote,p.role==='cleaner'?'Cleaner':'Customer');
  }
  if(entityType==='booking') {
    const b=check(await db.from('bookings').select('id,booking_reference,customer_id,cleaner_id,address_id,service_type,status,scheduled_date,scheduled_start_time,created_at,actual_start_time,actual_end_time,payment_captured_at,payment_preauth_failed_at,payment_capture_failed_at,stripe_payment_intent_id,amount_total,payment_status,estimated_duration_hours,is_recurring,recurrence_pattern,cancelled_at,cancelled_by,schedule_changed_at').eq('id',entityId).maybeSingle(),'BOOKING');
    if(!b) return {outcome:'missing_source'};
    const p=check(await db.from('profiles').select('id,email,role,stripe_customer_id').eq('id',b.customer_id).single(),'BOOKING_CUSTOMER');
    if(!p || !maySyncZohoEmail(p.email)) return {outcome:'excluded_preview_or_test'};
    // An admin-created profile does not prove this specific booking was assisted.
    const draftOrigin = check(await db.from('booking_drafts').select('prepared_by')
      .eq('completed_booking_id',b.id).limit(1).maybeSingle(),'BOOKING_ORIGIN');
    const {remote}=await getRemote('Deals','Booking_Reference',b.booking_reference);
    if (!remote) {
      const legacy = await findCrmByKey('Deals','Deal_Name',`MUN-${b.id.replaceAll('-','').slice(0,6).toUpperCase()}`);
      if (legacy) throw new ZohoPermanentError('CRM_LEGACY_BOOKING_LINK_REVIEW_REQUIRED');
    }
    const customer=await syncCrmEntity('contact',b.customer_id);
    const cleaner=b.cleaner_id?await syncCrmEntity('contact',b.cleaner_id):null;
    if (!customer.id) return {outcome:'excluded_customer'};
    if (b.cleaner_id && !cleaner?.id) throw new ZohoPermanentError('CRM_CLEANER_LINK_UNRESOLVED');
    const response=b.cleaner_id?check(await db.from('cleaner_job_responses').select('response,responded_at,expires_at').eq('booking_id',b.id).eq('cleaner_id',b.cleaner_id).maybeSingle(),'ACCEPTANCE'):null;
    const terms = b.payment_status === 'released' && b.stripe_payment_intent_id
      ? check(await db.from('zoho_booking_terms').select('intent_id,booking_id,booking_reference,customer_id,service_type,recurring,hours,amount_pence')
        .eq('booking_id',b.id).eq('intent_id',b.stripe_payment_intent_id).maybeSingle(),'TERMS') : null;
    const receipt = terms ? await readReceipt(terms.intent_id) : null;
    const review=check(await db.from('ratings').select('overall_score,created_at').eq('booking_id',b.id).maybeSingle(),'REVIEW');
    const address=b.address_id?check(await db.from('addresses').select('postcode').eq('id',b.address_id).maybeSingle(),'POSTCODE'):null;
    const cancelRole=b.cancelled_by?check(await db.from('profiles').select('role').eq('id',b.cancelled_by).maybeSingle(),'CANCELLATION'):null;
    const items=check(await db.from('payout_items').select('payout_id,transferred_at').eq('booking_id',b.id),'PAYOUT_ITEMS')??[];
    const payoutIds=Array.from(new Set(items.map(x=>x.payout_id)));
    const paid=payoutIds.length?check(await db.from('payouts').select('status,processed_at').in('id',payoutIds).eq('status','paid').order('processed_at',{ascending:false}).limit(1).maybeSingle(),'PAYOUT_SENT'):null;
    const desired=bookingSnapshot(b,{preparedByAdmin:Boolean(draftOrigin?.prepared_by),customerId:customer.id,cleanerId:cleaner?.id,response,terms,receipt,payer:p.stripe_customer_id,
      acceptedAt:response?.response === 'accepted' ? response.responded_at : null,
      review,postcode:address?.postcode,lead:await leadFor(p),internal:internalAccount(p.email,p.role),
      serviceName:bookingServiceName(b),cancelledBy:cancelRole?.role?String(cancelRole.role).replace(/^./,c=>c.toUpperCase()):undefined,
      milestones:state?.milestones??{},payoutSentAt:paid?.processed_at});
    return saveRecord(entityType,entityId,'Deals','Booking_Reference',desired,remote);
  }
  if(entityType==='lead') {
    const l=check(await db.from('leads').select('id,email,phone,first_name,last_name,status,do_not_contact,profile_id,created_at,callback_requested_at').eq('id',entityId).maybeSingle(),'LEAD');
    if(!l?.email||!maySyncZohoEmail(l.email)) return {outcome:'excluded_lead'};
    // Do not re-run callback intake: it creates call tasks for repeat enquiries.
    // Reconciliation updates the existing lead silently, retaining Sales' owner/status.
    const {remote}=await getRemote('Leads','Mundoria_Prospect_ID',l.id,l.email);
    if (remote?.['$converted'] === true || remote?.Converted === true) return {id:remote.id,outcome:'converted_lead_preserved'};
    if(!remote && (!l.callback_requested_at || l.profile_id || internalAccount(l.email))) return {outcome:'registered_contact_not_new_lead'};
    if (!remote && await findCrmByKey('Contacts','Email',l.email)) return {outcome:'existing_contact_preserved'};
    if (!remote) {
      const intake = check(await db.from('zoho_sales_intake').select('completed_at').eq('lead_id',l.id).maybeSingle(),'CALLBACK_INTAKE');
      if (intake && !intake.completed_at) throw new CrmRetryError('CRM_CALLBACK_INTAKE_PENDING');
    }
    const consent = check(await db.from('lead_consents').select('granted,basis').eq('lead_id',l.id).eq('channel','email').in('basis',['opt_in','withdrawn']).order('captured_at',{ascending:false}).limit(1).maybeSingle(),'LEAD_CONSENT');
    const suppressed = l.do_not_contact || l.status==='unsubscribed' || internalAccount(l.email) || remote?.Email_Opt_Out===true || consent?.granted!==true || consent?.basis!=='opt_in';
    const desired:CrmRecord={Mundoria_Prospect_ID:l.id,Email:l.email,First_Name:l.first_name||undefined,Last_Name:l.last_name||l.first_name||'Mundoria enquiry',Phone:l.phone||undefined,
      User_Type:CRM_USER_TYPE.customer,Enquiry_Type:CRM_ENQUIRY_TYPE.cleaning,Enquiry_Date:ukDate(l.callback_requested_at??l.created_at),
      Preferred_Contact_Method:l.callback_requested_at?'Phone':undefined,
      ...(!remote?{Company:'Household enquiry',Enquiry_Status:CRM_ENQUIRY_STATUS.new,Email_Opt_Out:true}:{}),
      Email_Opt_Out: Boolean(suppressed),
      ...(l.status==='booked'?{Enquiry_Status:CRM_ENQUIRY_STATUS.converted}:{}),
    };
    return saveRecord(entityType,entityId,'Leads','Mundoria_Prospect_ID',desired,remote);
  }
  // Drafts are reconciled to their registered Contact. Never send bearer resume
  // tokens, arbitrary draft JSON, or guessed booking dates into CRM.
  const draft=check(await db.from('booking_drafts').select('user_id,completed_booking_id').eq('id',entityId).maybeSingle(),'DRAFT');
  if(draft?.completed_booking_id) await enqueueCrmRecord('booking',draft.completed_booking_id);
  if(draft?.user_id) await enqueueCrmRecord('contact',draft.user_id);
  return {outcome:'draft_link_reconciled'};
}
