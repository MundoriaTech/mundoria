import assert from "node:assert/strict";
import test from "node:test";

import { LIFECYCLE_EMAILS, lifecycleCopy } from "../../lib/email/lifecycle-library";
import { outstandingSteps } from "../../lib/email/lifecycle-rules";
import { renderEmailTemplate } from "../../lib/email/templates";

const dashboard = "https://www.mundoria.co.uk/cleaner/dashboard";

test("the onboarding reminder separates the actual outstanding tasks from the next paragraph", () => {
  for (const examPassed of [false, true]) {
    const steps = outstandingSteps({ examPassed });
    const copy = lifecycleCopy("cleaner.05", {
      outstanding_onboarding_steps: steps,
      recruitment_contact_email: "hello@mundoria.co.uk",
    }, dashboard);
    const { html, text } = renderEmailTemplate("outreach.message", { ...copy, audience: "cleaner" });
    assert.equal(html.match(/<li /g)?.length, examPassed ? 2 : 3);
    assert.equal(html.includes("Getting started guide"), !examPassed);
    assert.match(html, /<\/p><ul [^>]*><li /);
    assert.match(html, /Press Submit[^<]*<\/li><\/ul><p [^>]*>Once you submit/);
    assert.ok(text.includes(`\n\n${steps}\n\nOnce you submit`));
    assert.ok(text.includes(dashboard));
  }
});

test("line breaks, lists and untrusted values survive HTML and plain-text rendering", () => {
  const body = "Address: A & B\r\nFlat 1\r\n• First <item>\r\n- Second\r\n* Third\r\nAfterwards\r\n\r\n2) Check\r\n3. Confirm\r\n\r\nCost £3.50 • 10:30";
  const { html, text } = renderEmailTemplate("outreach.message", { body });
  assert.match(html, /<strong>Address:<\/strong> A &amp; B<br>Flat 1<\/p><ul /);
  assert.match(html, /First &lt;item&gt;<\/li>/);
  assert.match(html, /<\/ul><p [^>]*>Afterwards<\/p><ol start="2"/);
  assert.equal(html.match(/<li /g)?.length, 5);
  assert.match(html, /Cost £3.50 • 10:30<\/p>/);
  assert.ok(text.includes(body.replace(/\r\n/g, "\n")));
});

test("detail cards keep multiline notes and do not repeat inbox metadata", () => {
  const { html, text } = renderEmailTemplate("system.generic", {
    title: "Next steps", preview: "For your inbox", body: "Please review.",
    note: "• <img src=x>\n• A & B", securityNote: "Keep this safe.\nDo not forward.",
  });
  assert.doesNotMatch(html, /<img src=x>|>Preview:|>Security Note:/);
  assert.match(html, /<li [^>]*>&lt;img src=x&gt;<\/li>/);
  assert.match(html, /Keep this safe\.<br>Do not forward\./);
  assert.ok(text.includes("Note:\n• <img src=x>\n• A & B"));
  assert.doesNotMatch(text, /For your inbox/);
  assert.ok(text.includes("Keep this safe.\nDo not forward."));
});

test("lifecycle booking, payment and payout details each occupy their own line", () => {
  for (const item of LIFECYCLE_EMAILS) {
    assert.doesNotMatch(item.body, /}} +[A-Z][a-z ]+: {{/, item.id);
    const values = Object.fromEntries(Array.from(
      (item.body + item.subject).matchAll(/{{([a-z_]+)}}/g), m => [m[1], "Test & example"],
    ));
    const copy = lifecycleCopy(item.id, values, item.actionLabel ? dashboard : undefined);
    const { html, text } = renderEmailTemplate("outreach.message", copy);
    assert.ok(text.includes(copy.body), item.id);
    assert.equal(html.match(/<li /g)?.length ?? 0, copy.body.match(/^• /gm)?.length ?? 0, item.id);
    if (item.id === "customer.09") {
      assert.match(html, /<strong>Reference:<\/strong> Test &amp; example<br><strong>Service:<\/strong>/);
      assert.match(text, /\nDate: Test & example\nTime: Test & example/);
    }
  }
});
