import assert from "node:assert/strict";
import test from "node:test";
import { LIFECYCLE_EMAILS, lifecycleCopy } from "../../lib/email/lifecycle-library";
import { renderEmailTemplate } from "../../lib/email/templates";
import { calendarForTemplate } from "../../lib/calendar/invites";

test("all 51 source lifecycle messages render without unresolved placeholders",()=>{
  assert.equal(LIFECYCLE_EMAILS.length,51);
  assert.equal(new Set(LIFECYCLE_EMAILS.map(m=>m.id)).size,51);
  for(const m of LIFECYCLE_EMAILS) {
    const values=Object.fromEntries(Array.from((m.subject+m.body).matchAll(/\{\{([a-z_]+)\}\}/g),x=>[x[1],"Synthetic value"]));
    const copy=lifecycleCopy(m.id,values,m.actionLabel?"https://www.mundoria.co.uk/dashboard":undefined);
    assert.equal((copy.subject+copy.body).includes("{{"),false,m.id);
  }
  assert.throws(()=>lifecycleCopy("cleaner.10",{},"https://www.mundoria.co.uk/cleaner/dashboard"),/VALUE_REQUIRED/);
  assert.throws(()=>lifecycleCopy("customer.17",{},"https://malicious.invalid"),/UNSAFE_ACTION/);
});
test("received, confirmed and approved mean different things in actual emails",()=>{
  const received=renderEmailTemplate("customer.booking_confirmed",{});
  assert.match(received.subject,/got your Mundoria booking/);assert.doesNotMatch(received.subject,/confirmed/);
  assert.match(renderEmailTemplate("customer.session_confirmed",{cleanerName:"Synthetic Cleaner"}).html,/has accepted/);
  assert.doesNotMatch(lifecycleCopy("cleaner.06",{recruitment_contact_email:"recruitment@fixture.invalid"},"https://www.mundoria.co.uk/cleaner/dashboard").subject,/completed your onboarding/i);
  assert.equal(calendarForTemplate("customer.booking_requested",{bookingId:"00000000-0000-4000-8000-000000000001"}),null);
  assert.ok(calendarForTemplate("customer.session_confirmed",{bookingId:"00000000-0000-4000-8000-000000000001"}));
});
