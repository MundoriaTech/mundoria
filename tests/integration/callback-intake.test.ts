import assert from "node:assert/strict";
import test from "node:test";
import { queueZohoSalesEnquiry } from "../../lib/zoho/sales-intake";
import { invalidateCrmToken } from "../../lib/zoho/crm";

test("existing callback intake still creates one assigned lead and preserves an unsubscribe on repeat contact", async () => {
  const original = globalThis.fetch, previous = { ...process.env };
  Object.assign(process.env, { NODE_ENV: "production", VERCEL_ENV: "production", ZOHO_PREVIEW_TEST_EMAIL: "",
    ZOHO_CRM_RECONCILIATION_ENABLED:"true", ZOHO_CLIENT_ID: "fixture", ZOHO_CLIENT_SECRET: "fixture", ZOHO_REFRESH_TOKEN: "fixture",
    ZOHO_ACCOUNTS_URL: "https://accounts.zoho.com", ZOHO_API_DOMAIN: "https://www.zohoapis.com",
    ZOHO_CRM_SALES_ASSIGNMENT_RULE_ID: "12345", NEXT_PUBLIC_SUPABASE_URL: "https://db.fixture.invalid", SUPABASE_SERVICE_ROLE_KEY: "fixture" });
  invalidateCrmToken();
  let registered=false,contactTasks=0;
  const queue: Record<string, unknown> = {};
  let remote: Record<string, unknown> | null = null, creates = 0, repeatTasks = 0;
  const respond = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input)), method = init?.method ?? "GET";
    if (url.hostname === "accounts.zoho.com") return respond({ access_token: "fixture", api_domain: "https://www.zohoapis.com", expires_in: 3600 });
    if (url.hostname === "db.fixture.invalid") {
      const table = url.pathname.split("/").at(-1);
      if (table === "zoho_sales_intake") {
        if (["POST", "PATCH"].includes(method)) {
          Object.assign(queue, JSON.parse(String(init?.body)));
          const headers = new Headers(init?.headers);
          return respond(headers.get("accept")?.includes("object") ? { lead_id: "lead-1" } : headers.get("prefer")?.includes("return=representation") ? [{ lead_id: "lead-1" }] : null);
        }
        return respond(queue.completed_at ? [] : [queue]);
      }
      if (table === "leads") return respond({ status: "new", do_not_contact: false });
      if (table === "lead_consents") return respond({ granted: true, basis: "opt_in" });
      if (table === "callback_leads") return respond({ email: "callback@fixture-mail.co.uk", first_name: "Test", last_name: "Enquiry", phone: "07000000000", source: "website", created_at: "2026-12-11T12:00:00Z" });
      throw new Error("Unexpected fixture table");
    }
    assert.equal(url.hostname, "www.zohoapis.com", "A test must never call another host");
    if (url.pathname.endsWith("/Contacts/search")) return respond({data:registered ? [{id:"201",Email:"callback@fixture-mail.co.uk",Owner:{id:"999"}}] : []});
    if (url.pathname.endsWith("/Leads/search")) return respond({ data: remote ? [remote] : [] });
    const body = JSON.parse(String(init?.body));
    if (url.pathname.endsWith("/Leads") && method === "POST") {
      creates++; assert.equal(body.lar_id, "12345"); assert.deepEqual(body.trigger, []);
      remote = { ...body.data[0], id: "101", Owner: { id: "999" }, Lead_Status: "Connected — Qualifying" };
    } else if (url.pathname.endsWith("/Leads/101") && method === "PUT") {
      Object.assign(remote!, body.data[0]);
    } else if (url.pathname.endsWith("/Tasks") && registered) {
      assert.equal(body.data[0].Who_Id.id,"201");assert.equal(body.data[0].What_Id,undefined);contactTasks++;
    } else if (url.pathname.endsWith("/Tasks")) repeatTasks++;
    else assert.ok(url.pathname.endsWith("/Notes"));
    return respond({ data: [{ status: "success", details: { id: "101" } }] });
  };
  try {
    await queueZohoSalesEnquiry("lead-1", "callback-1", "callback@fixture-mail.co.uk");
    assert.equal(creates, 1); assert.ok(queue.completed_at);
    assert.ok(remote);
    const record = remote as Record<string, unknown>;
    assert.equal(record.Mundoria_Prospect_ID, "lead-1"); assert.equal(record.Email_Opt_Out, false);
    record.Email_Opt_Out = true;
    await queueZohoSalesEnquiry("lead-1", "callback-2", "callback@fixture-mail.co.uk");
    assert.equal(creates, 1); assert.equal(repeatTasks, 1);
    assert.equal(record.Email_Opt_Out, true); assert.equal(record.Lead_Status, "Connected — Qualifying");
    assert.deepEqual(record.Owner, { id: "999" });
    registered=true;remote=null;
    await queueZohoSalesEnquiry("lead-1","callback-3","callback@fixture-mail.co.uk");
    assert.equal(contactTasks,1);assert.equal(creates,1,"Registered callbacks must not create new leads");
  } finally {
    globalThis.fetch = original; invalidateCrmToken();
    for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
    Object.assign(process.env, previous);
  }
});
