import assert from "node:assert/strict";
import test from "node:test";
import { syncCrmEntity } from "../../lib/zoho/crm-reconciliation";
import { crmRequest, CrmRetryError, findCrmByKey } from "../../lib/zoho/crm-api";
import { invalidateCrmToken } from "../../lib/zoho/crm";

test("mocked production boundary: contact/cleaner/lead/booking create, update, repeat, retries and pagination",async()=>{
  const original=globalThis.fetch;
  const previous={...process.env};
  Object.assign(process.env,{NODE_ENV:"production",VERCEL_ENV:"production",ZOHO_PREVIEW_TEST_EMAIL:"",ZOHO_CLIENT_ID:"fixture",ZOHO_CLIENT_SECRET:"fixture",ZOHO_REFRESH_TOKEN:"fixture",ZOHO_ACCOUNTS_URL:"https://accounts.zoho.com",ZOHO_API_DOMAIN:"https://www.zohoapis.com",NEXT_PUBLIC_SUPABASE_URL:"https://db.fixture.invalid",SUPABASE_SERVICE_ROLE_KEY:"fixture"});
  invalidateCrmToken();
  const uid="00000000-0000-4000-8000-000000000001",cid="00000000-0000-4000-8000-000000000002",bid="00000000-0000-4000-8000-000000000003",lid="00000000-0000-4000-8000-000000000004";
  const tables:Record<string,Record<string,unknown>[]>={
    profiles:[{id:uid,email:"customer@fixture-mail.co.uk",role:"customer",full_name:"Test Customer",created_at:"2026-12-01T12:00:00Z"},{id:cid,email:"cleaner@fixture-mail.co.uk",role:"cleaner",full_name:"Test Cleaner",created_at:"2026-12-01T12:00:00Z"}],
    cleaner_profiles:[{id:cid,status:"pending",onboarding_complete:true}],
    leads:[{id:lid,email:"lead@fixture-mail.co.uk",first_name:"Test",last_name:"Lead",created_at:"2026-12-01T12:00:00Z",callback_requested_at:"2026-12-01T12:00:00Z",status:"new"}],
    bookings:[{id:bid,booking_reference:"MUN-00000000000040008000000000000003",customer_id:uid,cleaner_id:cid,service_type:"one_off",scheduled_date:"2026-12-15",scheduled_start_time:"10:00",created_at:"2026-12-01T12:00:00Z",amount_total:5150,payment_status:"unpaid",status:"pending",estimated_duration_hours:2}],
    payouts:[{id:"paid",cleaner_id:cid,net_amount:3025,gross_amount:4000,status:"paid",created_at:"2026-12-12T09:00:00Z"}],
    booking_drafts:[{id:"draft",user_id:uid,completed_booking_id:bid,prepared_by:"staff"}],
    zoho_crm_records:[],zoho_crm_sync_log:[],
  };
  const remote:Record<string,Record<string,unknown>[]>={Contacts:[],Deals:[],Leads:[]};
  const writes:Array<{module:string;method:string;body:unknown}>=[];
  let serial=100,rateLimit=false,networkFailure=false,expired=false,pages=0;
  const fieldNames="Application_Reference Working_Availability Onboarding_Call_At Onboarding_Call_Status Active_Cleaning_Services Needs_Intervention Operations_Action Payment_Check Mundoria_User_ID Email First_Name Last_Name Phone User_Type Account_Status Signup_Date1 Signup_Date Last_Login_Date Last_Activity_Date Currency Is_Internal_Test Marketing_Consent Email_Opt_Out Complaint_Open Cleaner_Stage Onboarding_Status Document_Verification_Status Cleaner_Service_Area Completed_Bookings Last_Completed_Booking_Date Last_Job_Date Cancelled_Bookings Bookings_Accepted First_Accepted_Booking_Date Total_Earnings Payout_Status Completed_Bookings_Count First_Booking_Date Last_Booking_Date Booking_Status Customer_Lifecycle_Stage Lifetime_Value Mailing_Zip Mailing_City Booking_Reference Deal_Name Stage Booking_Date Booking_Received_At Scheduled_Cleaning_Date Closing_Date Service_Type Customer Contact_Name Assigned_Cleaner Booking_Source Booking_Channel UTM_Source UTM_Medium UTM_Campaign Amount Price_Quoted Payment_Reference Payment_Status Hours_Booked Frequency Cancelled_By Cancelled_At Cancellation_Reason Rescheduled_At Review_Rating Review_Submitted_At Started_At Completed_At Payment_Taken_At Cleaner_Accepted_At Payout_Processing_At Payout_Sent_At Postcode_Area Mundoria_Prospect_ID Enquiry_Type Enquiry_Date Preferred_Contact_Method Company Enquiry_Status".split(" ");
  const fields=fieldNames.map(api_name=>({api_name,data_type:"text",...(["Mundoria_User_ID","Booking_Reference","Mundoria_Prospect_ID"].includes(api_name)?{unique:{casesensitive:"1"}}:{})}));
  const respond=(v:unknown,status=200,headers:Record<string,string>={})=>new Response(JSON.stringify(v),{status,headers:{"Content-Type":"application/json",...headers}});
  globalThis.fetch=async(input,init)=>{
    const u=new URL(String(input));const method=init?.method??"GET";
    if (u.hostname==="accounts.zoho.com") return respond({access_token:"fixture-token",api_domain:"https://www.zohoapis.com",expires_in:3600});
    if (u.hostname==="db.fixture.invalid") {
      const table=u.pathname.split("/").at(-1)!;
      if(table==="crm_account_metadata") return respond({emailVerified:true,lastLogin:"2026-12-10T12:00:00Z"});
      const selected = u.searchParams.get("select")?.split(",") ?? [];
      if (table==="bookings" && selected.includes("created_by_admin")) throw Error("Admin preparation lives on booking_drafts");
      if (table==="payouts" && selected.includes("amount")) throw Error("Payouts have net_amount and gross_amount");
      let rows=tables[table]??[];
      if(method==="POST") {
        const body=JSON.parse(String(init?.body));
        for(const r of Array.isArray(body)?body:[body]) {
          const old=table==="zoho_crm_records"?rows.find(x=>x.entity_type===r.entity_type&&x.entity_id===r.entity_id):null;
          if(old) Object.assign(old,r);else rows.push(r);
        }
        tables[table]=rows;return respond(null,201);
      }
      for(const [k,v] of Array.from(u.searchParams.entries())) {
        if(v.startsWith("eq.")) rows=rows.filter(r=>String(r[k])===v.slice(3));
        if(v==="is.null") rows=rows.filter(r=>r[k]==null);
        if(v.startsWith("in.(")) rows=rows.filter(r=>v.slice(4,-1).split(",").includes(String(r[k])));
      }
      const offset=Number(u.searchParams.get("offset")??0),limit=Number(u.searchParams.get("limit")??1000);
      if(table==="bookings"&&u.searchParams.has("offset")) pages++;
      rows=rows.slice(offset,offset+limit);
      const single=String(new Headers(init?.headers).get("accept")).includes("object");
      return respond(single?rows[0]??null:rows);
    }
    assert.equal(u.hostname,"www.zohoapis.com","No live network calls are allowed");
    if (networkFailure) {networkFailure=false;throw new Error("synthetic disconnect");}
    if (rateLimit) {rateLimit=false;return respond({code:"TOO_MANY_REQUESTS"},429,{"retry-after":"120"});}
    if (expired) {expired=false;return respond({code:"INVALID_TOKEN"},401);}
    if(u.pathname.endsWith("/settings/fields")) return respond({fields});
    if(u.pathname.endsWith("/settings/layouts")) return respond({layouts:(u.searchParams.get("module")==="Contacts"?["Customer","Cleaner"]:["Standard"]).map((name,i)=>({id:String(i+1),name,sections:[{fields}]}))});
    const [module,part]=u.pathname.split("/").slice(3);
    if(part==="search") {
      const criterion=u.searchParams.get("criteria")!;const [key,value]=criterion.slice(1,-1).split(":equals:");
      return respond({data:remote[module].filter(r=>String(r[key]).includes(value)),info:{more_records:false}});
    }
    if(method==="GET") return respond({data:remote[module].filter(r=>r.id===part)});
    const body=JSON.parse(String(init?.body));writes.push({module,method,body});
    assert.deepEqual(body.trigger,[]);assert.equal(body.skip_feature_execution[0].name,"cadences");
    let old=method==="PUT"?remote[module].find(r=>r.id===part):remote[module].find(r=>r[body.duplicate_check_fields[0]]===body.data[0][body.duplicate_check_fields[0]]);
    const action=old?"update":"insert";
    if(!old) {old={id:String(++serial)};remote[module].push(old);}
    Object.assign(old,body.data[0],{Modified_Time:"2026-12-11T12:00:00Z"});
    return respond({data:[{status:"success",action,details:{id:old.id}}]});
  };
  try {
    assert.equal((await syncCrmEntity("contact",uid)).outcome,"created");
    assert.equal((await syncCrmEntity("contact",cid)).outcome,"created");
    assert.equal(remote.Contacts[1].Onboarding_Status,"In Progress");
    assert.equal(remote.Contacts[1].Total_Earnings,30.25);
    assert.equal(remote.Contacts[0].Booking_Status,"Cleaner Assigned");
    Object.assign(tables.cleaner_profiles[0],{application_reference:"TEST-1",interview_status:"awaiting",interview_scheduled_at:"2027-07-02T09:00:00+01:00"});
    tables.cleaner_services=[{id:"s",cleaner_id:cid,service_type:"regular",is_active:true},{id:"d",cleaner_id:cid,service_type:"deep",is_active:false}];
    tables.cleaner_availability=[{id:"a",cleaner_id:cid,day_of_week:1,start_time:"08:00:00",end_time:"11:30:00",is_available:true}];
    tables.cleaner_absences=[{id:"h",cleaner_id:cid,starts_on:"2099-01-01",ends_on:"2099-01-02",note:"PRIVATE"}];
    await syncCrmEntity("contact",cid);
    const candidate=remote.Contacts[1];
    assert.equal(candidate.Working_Availability,"Unavailable on 2099-01-01 to 2099-01-02; Mon 08:00–11:30");
    assert.match(String(candidate.Active_Cleaning_Services),/regular/i);
    assert.doesNotMatch(String(candidate.Active_Cleaning_Services),/deep/i);
    assert.equal(candidate.Onboarding_Call_At,"2027-07-02T08:00:00+00:00");
    assert.equal(candidate.Application_Reference,"TEST-1");
    tables.cleaner_profiles[0].interview_scheduled_at="2027-12-02T10:00:00Z";
    await syncCrmEntity("contact",cid);
    assert.equal(candidate.Onboarding_Call_At,"2027-12-02T10:00:00+00:00");
    tables.cleaner_profiles[0].interview_scheduled_at=null;
    tables.cleaner_services=[];tables.cleaner_absences=[];tables.cleaner_availability=[];
    await syncCrmEntity("contact",cid);
    assert.equal(candidate.Onboarding_Call_Status,"Not Scheduled");
    assert.equal(candidate.Onboarding_Call_At,null);
    assert.equal(candidate.Working_Availability,null);
    assert.equal(candidate.Active_Cleaning_Services,null);
    assert.equal(await findCrmByKey("Contacts","Email","ustomer@fixture-mail.co.uk"),null);
    assert.equal(JSON.stringify(writes).includes("PRIVATE"),false);
    Object.assign(tables.cleaner_profiles[0],{id_document_status:"verified",right_to_work_status:"verified",headshot_status:"verified",utr_document_status:"verified",interview_status:"completed",dbs_document_status:"pending",insurance_status:"pending"});
    await syncCrmEntity("contact",cid);assert.equal(remote.Contacts[1].Document_Verification_Status,"Pending","Missing DBS/insurance must prevent CRM approval");
    tables.profiles[0].phone="07000000000";
    assert.equal((await syncCrmEntity("contact",uid)).outcome,"updated");
    assert.equal((await syncCrmEntity("contact",uid)).outcome,"skipped");
    tables.profiles[0].phone=null;
    await syncCrmEntity("contact",uid);assert.equal(remote.Contacts[0].Phone,"07000000000");
    assert.equal((await syncCrmEntity("lead",lid)).outcome,"created");
    tables.leads[0].status="booked";await syncCrmEntity("lead",lid);assert.equal(remote.Leads[0].Enquiry_Status,"Converted");
    assert.equal((await syncCrmEntity("booking",bid)).outcome,"created");
    assert.equal(remote.Deals[0].Booking_Source,"Admin");
    assert.equal(remote.Deals[0].Amount,51.5);assert.equal(remote.Deals[0].Booking_Status,"Cleaner Assigned");
    assert.equal(remote.Deals[0].Needs_Intervention,true);
    assert.equal(remote.Deals[0].Operations_Action,"Awaiting cleaner acceptance");
    tables.cleaner_job_responses=[{id:"r",booking_id:bid,cleaner_id:cid,response:"accepted",responded_at:"2026-12-11T11:00:00Z"}];
    await syncCrmEntity("booking",bid);assert.equal(remote.Deals[0].Booking_Status,"Cleaner Assigned");
    assert.equal(remote.Deals[0].Needs_Intervention,false);
    assert.equal(remote.Deals[0].Operations_Action,null);
    assert.ok(remote.Deals[0].Cleaner_Accepted_At);
    tables.bookings[0].cleaner_id=null;
    await syncCrmEntity("booking",bid);
    assert.equal(remote.Deals[0].Assigned_Cleaner,null);
    assert.equal(remote.Deals[0].Cleaner_Accepted_At,null);
    assert.equal(remote.Deals[0].Operations_Action,"Find a cleaner");
    tables.bookings[0].cleaner_id=cid;
    tables.bookings[0].status="completed";tables.bookings[0].payment_status="released";
    tables.ratings=[{id:"rating",booking_id:bid,overall_score:4.75,created_at:"2026-12-11T12:00:00Z"}];
    await syncCrmEntity("booking",bid);assert.equal(remote.Deals[0].Review_Rating,4.75);assert.equal(remote.Deals[0].Payment_Status,"Needs Review","A release without payment evidence is not proof");
    const before=writes.length;await syncCrmEntity("booking",bid);assert.equal(writes.length,before,"Daily/event replay must not write unchanged records");
    assert.equal(remote.Contacts.length,2);assert.equal(remote.Deals.length,1);assert.equal(remote.Leads.length,1);
    tables.bookings[0].status="cancelled";await syncCrmEntity("booking",bid);assert.equal(remote.Deals[0].Stage,"Closed Lost");
    networkFailure=true;await assert.rejects(syncCrmEntity("contact",uid),CrmRetryError);assert.ok(tables.zoho_crm_sync_log.some(r=>r.outcome==="failed"));
    await syncCrmEntity("contact",uid);assert.equal(tables.zoho_crm_records.find(r=>r.entity_id===uid)?.error_code,null);
    rateLimit=true;await assert.rejects(crmRequest("/Contacts/search"),(e:unknown)=>e instanceof CrmRetryError&&e.retryAfterMs===120000);
    expired=true;await crmRequest("/Contacts/search?criteria=(Email:equals:none)");
    remote.Leads[0].$converted=true;assert.equal((await syncCrmEntity("lead",lid)).outcome,"converted_lead_preserved");
    remote.Contacts.push({...remote.Contacts[0],id:"999"});await assert.rejects(findCrmByKey("Contacts","Mundoria_User_ID",uid),/DUPLICATE_IDENTITY/);remote.Contacts.pop();
    tables.bookings=Array.from({length:1001},(_,i)=>({id:String(i),customer_id:uid,status:"completed",payment_status:"released",amount_total:100,created_at:"2026-12-01T12:00:00Z"}));
    pages=0;await syncCrmEntity("contact",uid);assert.equal(pages,3);assert.equal(remote.Contacts[0].Completed_Bookings_Count,1001);
  } finally {globalThis.fetch=original;for(const key of Object.keys(process.env)) if(!(key in previous)) delete process.env[key];Object.assign(process.env,previous);invalidateCrmToken();}
});
