import assert from "node:assert/strict";
import { test } from "node:test";

import { connectRebookCampaign } from "../../lib/zoho/campaigns";

const settings = {
  domain: "eu", clientId: "test", clientSecret: "test", refreshToken: "test",
  listKey: "pilot-list", triggerKey: "pilot-trigger", workflowKey: "pilot-workflow",
};

test("Campaigns uses the region and approved list and reports a handoff without subscribing anyone", async (context) => {
  const email = "sample@example.test";
  const requests: Request[] = [];
  const replies = [
    { access_token: "synthetic" },
    { code: "0", list_of_details: [{ contact_email: email }], status: "success" },
    { code: "200", triggered_leads: [email], status: "success" },
    { code: "200", ignored_leads: [email], status: "success" },
  ];
  context.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    requests.push(new Request(input, init));
    assert.ok(replies.length);
    return Response.json(replies.shift());
  });

  const campaign = await connectRebookCampaign(settings);
  assert.deepEqual(await campaign.activeRecipients(25), new Set([email]));
  assert.equal(await campaign.trigger(email), "submitted");
  assert.equal(await campaign.trigger(email), "suppressed");
  assert.equal(new URL(requests[0].url).origin, "https://accounts.zoho.eu");
  const list = new URL(requests[1].url);
  assert.equal(list.origin, "https://campaigns.zoho.eu");
  assert.equal(list.searchParams.get("listkey"), "pilot-list");
  assert.equal(list.searchParams.get("status"), "active");
  const trigger = new URL(requests[2].url);
  assert.equal(trigger.pathname, "/api/v1.1/workflow/pilot-workflow/action/trigger");
  assert.equal(requests[2].method, "POST");
  assert.deepEqual(JSON.parse(trigger.searchParams.get("details")!), {
    lead_email: email, listkey: "pilot-list", triggerkey: "pilot-trigger",
  });
  assert.equal(requests.some((request) => new URL(request.url).pathname.includes("subscribe") && request.method === "POST"), false);
});

test("Campaigns treats a success response without the requested contact as uncertain", async (context) => {
  const replies = [{ access_token: "synthetic" }, { code: "200", triggered_leads: [], status: "success" }];
  context.mock.method(globalThis, "fetch", async () => Response.json(replies.shift()));
  const campaign = await connectRebookCampaign(settings);
  await assert.rejects(campaign.trigger("sample@example.test"), /no outcome/);
});
