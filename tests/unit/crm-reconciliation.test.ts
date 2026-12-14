import assert from "node:assert/strict";
import test from "node:test";
import { contactSnapshot, bookingSnapshot, consentFields, internalAccount } from "../../lib/zoho/crm-snapshot";
import { changedCrmFields, validateCrmRecord, type CrmSchema } from "../../lib/zoho/crm-api";

const profile={id:"user-1",role:"customer",email:"person@fixture-mail.co.uk",full_name:"Alex Sample",created_at:"2026-07-01T23:30:00Z",phone:null};
test("customer consent, source timestamps and missing data are explicit",()=>{
  const c=contactSnapshot(profile,{emailVerified:true,lastLogin:"2026-07-02T10:00:00Z",consent:{granted:true,basis:"opt_in"},completed:[]});
  assert.equal(c.Mundoria_User_ID,"user-1");assert.equal(c.Signup_Date1,"2026-07-02");assert.equal(c.Signup_Date,undefined);
  assert.equal(c.Marketing_Consent,true);assert.equal(c.Email_Opt_Out,false);assert.equal(c.Account_Status,"Verified");
  assert.equal(c.Phone,undefined);assert.equal(c.Booking_Status,"Never Booked");
  assert.deepEqual(consentFields({optedIn:true,suppressed:false},{Email_Opt_Out:true}),{Marketing_Consent:false,Email_Opt_Out:true});
  for(const consent of [undefined,{granted:true,basis:"request"},{granted:false,basis:"withdrawn"}]) assert.equal(contactSnapshot(profile,{consent}).Email_Opt_Out,true);
});
test("cleaner application submission does not imply verified or activated",()=>{
  const c=contactSnapshot({...profile,role:"cleaner"},{cleaner:{status:"pending",onboarding_complete:true},documentStatus:"Pending",completed:[]});
  assert.equal(c.User_Type,"Cleaner");assert.equal(c.Cleaner_Stage,"Screening");assert.equal(c.Onboarding_Status,"In Progress");
  assert.equal(c.Document_Verification_Status,"Pending");assert.equal(c.Completed_Bookings,0);assert.equal(c.Completed_Bookings_Count,undefined);
  const suspended=contactSnapshot({...profile,role:"cleaner"},{cleaner:{status:"suspended"},consent:{basis:"opt_in",granted:true}});
  assert.equal(suspended.Account_Status,"Inactive");assert.equal(suspended.Marketing_Consent,false);
});
test("internal accounts cannot be marketed to even with an opt-in",()=>{
  const c=contactSnapshot({...profile,email:"operations@mundoria.co.uk"},{consent:{basis:"opt_in",granted:true}});
  assert.equal(c.Is_Internal_Test,true);assert.equal(c.Email_Opt_Out,true);
  assert.equal(internalAccount("test@test.com"),true);assert.equal(internalAccount("mundoria-qa-cleaner@yopmail.com"),true);
});
test("booking lifecycle preserves money, decimal ratings, London DST and sensitive-data boundaries",()=>{
  const b={id:"11223344-0000-4000-8000-000000000001",booking_reference:"MUN-11223344000040008000000000000001",status:"pending",scheduled_date:"2026-07-02",scheduled_start_time:"10:00",created_at:"2026-07-01T08:00:00Z",amount_total:5150,payment_status:"held",estimated_duration_hours:2.5,is_recurring:true,recurrence_pattern:"monthly",access_code:"SECRET-DOOR-CODE",private_notes:"Do not export"};
  const c=bookingSnapshot(b,{preparedByAdmin:true,customerId:"101",cleanerId:"102",serviceName:"One-Off Cleaning",review:{overall_score:4.75},milestones:{private_notes:"SECRET-DOOR-CODE"}});
  assert.equal(c.Booking_Status,"Booking Received");assert.equal(c.Cleaner_Accepted_At,undefined);
  assert.equal(c.Amount,51.5);assert.equal(c.Hours_Booked,2.5);assert.equal(c.Review_Rating,4.75);assert.equal(c.Booking_Source,"Admin");assert.equal(c.Frequency,"Monthly");
  assert.equal(Date.parse(String(c.Scheduled_Cleaning_Date)),Date.parse("2026-07-02T09:00:00Z"));
  assert.equal(JSON.stringify(c).includes("SECRET"),false);assert.equal(c.Payment_Status,"Card Authorised");
  assert.equal(bookingSnapshot({...b,status:"completed",payment_status:"released"},{acceptedAt:"2026-07-01T09:00:00Z"}).Stage,"Closed Won");
  assert.equal(bookingSnapshot({...b,status:"cancelled"},{}).Booking_Status,"Cancelled");
  assert.equal(bookingSnapshot({...b,status:"in_progress"},{}).Booking_Status,"In Progress");
});
test("unchanged snapshots do not write; false and zero update while missing values preserve CRM",()=>{
  assert.deepEqual(changedCrmFields({Phone:null,Marketing_Consent:false,Completed_Bookings:0,Customer:{id:"1"},Last_Login_Date:"2026-07-01T10:00:00+01:00"},{Phone:"existing",Marketing_Consent:true,Completed_Bookings:2,Customer:{id:"1",name:"A"},Last_Login_Date:"2026-07-01T09:00:00Z"}),{Marketing_Consent:false,Completed_Bookings:0});
  assert.deepEqual(changedCrmFields({Amount:51.5,Layout:{id:"x"}},{Amount:"51.50",Layout:{id:"x",name:"Standard"}}),{});
});
test("metadata validation rejects guessed fields, wrong picklist values and wrong layouts",()=>{
  const field={api_name:"Account_Status",data_type:"picklist",pick_list_values:[{actual_value:"Inactive",display_value:"Inactive"}]};
  const schema:CrmSchema={fields:new Map([[field.api_name,field]]),layouts:[{id:"1",name:"Customer",sections:[{fields:[field]}]}]};
  assert.equal(validateCrmRecord(schema,{Account_Status:"Inactive"},"Customer").Account_Status,"Inactive");
  assert.throws(()=>validateCrmRecord(schema,{Account_Status:"Deleted"},"Customer"),/PICKLIST_MISMATCH/);
  assert.throws(()=>validateCrmRecord(schema,{Signup_Date1:"2026-12-11"},"Customer"),/FIELD_MISSING/);
  assert.throws(()=>validateCrmRecord(schema,{Account_Status:"Inactive"},"Cleaner"),/LAYOUT_MISSING/);
});

test("a confirmed job needs acceptance plus evidence matching the correct booking, payer, service, hours and GBP",()=>{
  const b={id:"fixture",customer_id:"customer",cleaner_id:"cleaner",booking_reference:"REF",service_type:"regular",
    scheduled_date:"2027-02-04",scheduled_start_time:"10:00",stripe_payment_intent_id:"pi_test",payment_status:"released",
    estimated_duration_hours:2.5,amount_total:5000,status:"confirmed"};
  const terms={booking_id:b.id,booking_reference:"REF",customer_id:"customer",intent_id:"pi_test",service_type:"regular",recurring:false,hours:"2.50",amount_pence:5000};
  const receipt={id:"pi_test",amount:5000,amount_received:5000,status:"succeeded",currency:"gbp",refunded:0,disputed:false,
    metadata:{booking_id:"fixture",supabase_user_id:"customer"},customer:"cus_test"};
  const proof={terms,receipt,payer:"cus_test",acceptedAt:"2027-02-01T11:00:00Z"};
  const matched=bookingSnapshot(b,proof);
  assert.equal(matched.Payment_Status,"Paid");assert.equal(matched.Booking_Status,"Booking Confirmed");
  assert.equal(matched.Needs_Intervention,false);
  assert.equal(bookingSnapshot({...b,payment_status:"held"},proof).Booking_Status,"Cleaner Assigned");
  assert.equal(bookingSnapshot(b,{...proof,acceptedAt:null}).Booking_Status,"Cleaner Assigned");
  for (const change of [{customer_id:"other"},{booking_reference:"other"},{service_type:"deep"},{is_recurring:true},
    {amount_total:5100},{estimated_duration_hours:3},{stripe_payment_intent_id:"pi_other"}]) {
    const mismatch=bookingSnapshot({...b,...change},proof);
    assert.equal(mismatch.Payment_Status,"Needs Review");assert.equal(mismatch.Needs_Intervention,true);
    assert.notEqual(mismatch.Booking_Status,"Booking Confirmed");
  }
  const paidWith=(patch:Record<string,unknown>)=>bookingSnapshot(b,{...proof,receipt:{...receipt,...patch}});
  assert.equal(paidWith({customer:"wrong"}).Payment_Status,"Needs Review");
  assert.equal(paidWith({amount_received:3500}).Payment_Status,"Partially Paid");
  assert.equal(paidWith({amount_received:5500}).Payment_Status,"Needs Review");
  assert.equal(paidWith({currency:"usd"}).Payment_Status,"Needs Review");
  assert.equal(paidWith({refunded:100}).Payment_Status,"Refunded");
  assert.equal(bookingSnapshot({...b,status:"cancelled"},proof).Needs_Intervention,true);
  assert.equal(bookingSnapshot({...b,payment_status:"unpaid",payment_capture_failed_at:"2027-02-02"},{}).Payment_Status,"Failed");
  assert.equal(bookingSnapshot(b,{response:{response:"declined"}}).Operations_Action?.toString().includes("Reassign"),true);
});
