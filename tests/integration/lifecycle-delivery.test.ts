import assert from "node:assert/strict";
import test from "node:test";
import { sendLeadEmail } from "../../lib/outreach/channels";
import type { LeadRow } from "../../lib/outreach/leads";

test("journey email repeats do not resend; uncertain sends stay blocked; consent is checked again",async()=>{
  const original=globalThis.fetch,previous={...process.env};
  Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:"https://db.fixture.invalid",SUPABASE_SERVICE_ROLE_KEY:"fixture",RESEND_API_KEY:"fixture",ZOHO_CRM_RECONCILIATION_ENABLED:"false"});
  const records=new Map<string,any>();let sends=0,failSend=false,granted=true;
  let ledgerRequests = 0;
  const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json"}});
  globalThis.fetch=async(input,init)=>{
    const u=new URL(String(input));
    if(u.hostname==="api.resend.com") {sends++;if(failSend) throw new Error("Synthetic timeout");return response({id:`message-${sends}`});}
    assert.equal(u.hostname,"db.fixture.invalid");
    const table=u.pathname.split("/").at(-1);
    if(table==="lead_consents") return response([{channel:"email",granted,basis:granted?"opt_in":"withdrawn",captured_at:"2026-12-11T12:00:00Z"}]);
    if(table==="lifecycle_email_deliveries") {
      ledgerRequests++;
      const key=u.searchParams.get("event_key")?.slice(3);
      if(init?.method==="POST") {const body=JSON.parse(String(init.body));if(records.has(body.event_key)) return response({code:"23505",message:"Duplicate"},409);records.set(body.event_key,{...body,status:"pending"});return response(null,201);}
      if(init?.method==="PATCH") {Object.assign(records.get(key!),JSON.parse(String(init.body)));return response(null);}
      return response(records.get(key!));
    }
    if(table==="outreach_messages") return response({id:"log-1"},201);
    return response(null);
  };
  const lead={id:"lead-1",email:"customer@fixture-mail.co.uk",first_name:"Test",status:"new",do_not_contact:false,unsubscribe_token:"fixture",profile_id:null} as LeadRow;
  try {
    const message={body:"Synthetic test message",subject:"Synthetic test"};
    delete process.env.OUTREACH_EMAIL_DELIVERY_GUARD_ENABLED;
    assert.equal((await sendLeadEmail(lead, message, { eventKey: "before-migration" })).ok, true);
    assert.equal(ledgerRequests, 0);
    assert.equal(sends, 1);
    sends = 0;
    process.env.OUTREACH_EMAIL_DELIVERY_GUARD_ENABLED = "true";
    assert.equal((await sendLeadEmail(lead,message,{eventKey:"event-1"})).ok,true);
    assert.equal((await sendLeadEmail(lead,message,{eventKey:"event-1"})).ok,true);assert.equal(sends,1);
    failSend=true;assert.equal((await sendLeadEmail(lead,message,{eventKey:"event-2"})).ok,false);
    failSend=false;assert.equal((await sendLeadEmail(lead,message,{eventKey:"event-2"})).ok,false);assert.equal(sends,2);
    granted=false;assert.equal((await sendLeadEmail(lead,message,{eventKey:"event-3"})).ok,false);assert.equal(sends,2);
    granted=true;assert.equal((await sendLeadEmail({...lead,email:"qa@mundoria.co.uk"},message,{eventKey:"event-4"})).ok,false);assert.equal(sends,2);
  } finally {globalThis.fetch=original;for(const key of Object.keys(process.env)) if(!(key in previous)) delete process.env[key];Object.assign(process.env,previous);}
});
