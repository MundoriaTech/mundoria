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
  const tables:Record<string,Record<string, unknown>[]>={
    profiles:[{id:uid,email:"customer@fixture-mail.co.uk",role:"customer",full_name:"Test Customer",created_at:"2026-12-01T12:00:00Z"},{id:cid,email:"cleaner@fixture-mail.co.uk",role:"cleaner",full_name:"Test Cleaner",created_at:"2026-12-01T12:00:00Z"}],
    cleaner_profiles:[{id:cid,status:"pending",onboarding_complete:true}],
    leads:[{id:lid,email:"lead@fixture-mail.co.uk",first_name:"Test",last_name:"Lead",created_at:"2026-12-01T12:00:00Z",callback_requested_at:"2026-12-01T12:00:00Z",status:"new"}],
    bookings:[{id:bid,booking_reference:"MUN-00000000000040008000000000000003",customer_id:uid,cleaner_id:cid,service_type:"one_off",scheduled_date:"2026-12-15",scheduled_start_time:"10:00",created_at:"2026-12-01T12:00:00Z",amount_total:5150,payment_status:"unpaid",status:"pending",estimated_duration_hours:2}],
    zoho_crm_records:[],zoho_crm_sync_log:[],
  };
  const remote:Record<string,Record<string, unknown>[]>={Contacts:[],Deals:[],Leads:[]};
  const writes:Array<{module:string;method:string;body:unknown}>=[];
  let serial=100,rateLimit=false,networkFailure=false,expired=false,pages=0;
  const fieldNames="Mundoria_User_ID Email First_Name Last_Name Phone User_Type Account_Status Signup_Date1 Signup_Date Last_Login_Date Last_Activity_Date Currency Is_Internal_Test Marketing_Consent Email_Opt_Out Complaint_Open Cleaner_Stage Onboarding_Status Document_Verification_Status Cleaner_Service_Area Completed_Bookings Last_Completed_Booking_Date Last_Job_Date Cancelled_Bookings Bookings_Accepted First_Accepted_Booking_Date Total_Earnings Payout_Status Completed_Bookings_Count First_Booking_Date Last_Booking_Date Booking_Status Customer_Lifecycle_Stage Lifetime_Value Mailing_Zip Mailing_City Booking_Reference Deal_Name Stage Booking_Date Booking_Received_At Scheduled_Cleaning_Date Closing_Date Service_Type Customer Contact_Name Assigned_Cleaner Booking_Source Booking_Channel UTM_Source UTM_Medium UTM_Campaign Amount Price_Quoted Payment_Reference Payment_Status Hours_Booked Frequency Cancelled_By Cancelled_At Cancellation_Reason Rescheduled_At Review_Rating Review_Submitted_At Started_At Completed_At Payment_Taken_At Cleaner_Accepted_At Payout_Processing_At Payout_Sent_At Postcode_Area Mundoria_Prospect_ID Enquiry_Type Enquiry_Date Preferred_Contact_Method Company Enquiry_Status".split(" ");
  const fields=fieldNames.map(api_name=>({api_name,data_type:"text",...(["Mundoria_User_ID","Booking_Reference","Mundoria_Prospect_ID"].includes(api_name)?{unique:{casesensitive:"1"}}:{})}));
  const respond=(v:unknown,status=200,headers:Record<string,string>={})=>new Response(JSON.stringify(v),{status,headers:{"Content-Type":"application/json",...headers}});
  globalThis.fetch=async(input,init)=>{
    const u=new URL(String(input));const method=init?.method??"GET";
    if (u.hostname==="accounts.zoho.com") return respond({access_token:"fixture-token",api_domain:"https://www.zohoapis.com",expires_in:3600});
    if (u.hostname==="db.fixture.invalid") {
      const table=u.pathname.split("/").at(-1)!;
      if(table==="crm_account_metadata") return respond({emailVerified:true,lastLogin:"2026-12-10T12:00:00Z"});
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
      return respond({data:remote[module].filter(r=>String(r[key])===value),info:{more_records:false}});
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
    assert.equal(remote.Contacts[0].Booking_Status,"Booking Received","Provisional cleaner ID does not imply acceptance");
    Object.assign(tables.cleaner_profiles[0],{id_document_status:"verified",right_to_work_status:"verified",headshot_status:"verified",utr_document_status:"verified",interview_status:"completed",dbs_document_status:"pending",insurance_status:"pending"});
    await syncCrmEntity("contact",cid);assert.equal(remote.Contacts[1].Document_Verification_Status,"Pending","Missing DBS must prevent CRM approval");
    Object.assign(tables.cleaner_profiles[0],{dbs_document_status:"verified",dbs_verified:true,national_insurance_number:"JG103759A",utr_document_status:"pending",insurance_status:"expired"});
    await syncCrmEntity("contact",cid);
    assert.equal(remote.Contacts[1].Document_Verification_Status,"Approved");
    assert.equal(JSON.stringify(writes).includes("JG103759A"),false);
    tables.profiles[0].phone="07000000000";
    assert.equal((await syncCrmEntity("contact",uid)).outcome,"updated");
    assert.equal((await syncCrmEntity("contact",uid)).outcome,"skipped");
    tables.profiles[0].phone=null;
    await syncCrmEntity("contact",uid);assert.equal(remote.Contacts[0].Phone,"07000000000");
    assert.equal((await syncCrmEntity("lead",lid)).outcome,"created");
    tables.leads[0].status="booked";await syncCrmEntity("lead",lid);assert.equal(remote.Leads[0].Enquiry_Status,"Converted");
    assert.equal((await syncCrmEntity("booking",bid)).outcome,"created");
    assert.equal(remote.Deals[0].Amount,51.5);assert.equal(remote.Deals[0].Booking_Status,"Booking Received");
    tables.cleaner_job_responses=[{id:"r",booking_id:bid,cleaner_id:cid,response:"accepted",responded_at:"2026-12-11T11:00:00Z"}];
    await syncCrmEntity("booking",bid);assert.equal(remote.Deals[0].Booking_Status,"Cleaner Assigned");
    tables.bookings[0].status="completed";tables.bookings[0].payment_status="released";
    tables.ratings=[{id:"rating",booking_id:bid,overall_score:4.75,created_at:"2026-12-11T12:00:00Z"}];
    await syncCrmEntity("booking",bid);assert.equal(remote.Deals[0].Review_Rating,4.75);assert.equal(remote.Deals[0].Payment_Status,"Paid");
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
