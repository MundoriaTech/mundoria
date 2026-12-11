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
  const b={id:"11223344-0000-4000-8000-000000000001",booking_reference:"MUN-11223344000040008000000000000001",status:"pending",scheduled_date:"2026-07-02",scheduled_start_time:"10:00",created_at:"2026-07-01T08:00:00Z",amount_total:5150,payment_status:"held",estimated_duration_hours:2.5,created_by_admin:true,is_recurring:true,recurrence_pattern:"monthly",access_code:"SECRET-DOOR-CODE",private_notes:"Do not export"};
  const c=bookingSnapshot(b,{customerId:"101",cleanerId:"102",serviceName:"One-Off Cleaning",review:{overall_score:4.75},milestones:{private_notes:"SECRET-DOOR-CODE"}});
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
