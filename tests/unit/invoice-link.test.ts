import assert from "node:assert/strict";
import test from "node:test";

import { INVOICE_LINK_TTL_MS, signInvoiceLink, verifyInvoiceLink } from "../../lib/invoices/invoice-link";

const BOOKING = "33333333-3333-4333-8333-333333333333";
const OTHER_BOOKING = "44444444-4444-4444-8444-444444444444";
const USER = "11111111-1111-4111-8111-111111111111";

test("an invoice link opens only its own booking, for its own customer, until it expires", () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "test-secret";
  try {
    const now = Date.UTC(2026, 11, 17, 12);
    const token = signInvoiceLink(BOOKING, USER, now);
    assert.ok(token);
    assert.equal(verifyInvoiceLink(BOOKING, token, now + 60_000), USER);
    assert.equal(verifyInvoiceLink(OTHER_BOOKING, token, now), null);
    assert.equal(verifyInvoiceLink(BOOKING, token, now + INVOICE_LINK_TTL_MS + 1), null);

    const [expires, , sig] = token!.split(".");
    assert.equal(verifyInvoiceLink(BOOKING, `${expires}.22222222-2222-4222-8222-222222222222.${sig}`, now), null);
    assert.equal(verifyInvoiceLink(BOOKING, `${Number(expires) + 3_600_000}.${USER}.${sig}`, now), null);
    assert.equal(verifyInvoiceLink(BOOKING, "", now), null);
    assert.equal(verifyInvoiceLink(BOOKING, "garbage", now), null);

    process.env.CRON_SECRET = "a-different-secret";
    assert.equal(verifyInvoiceLink(BOOKING, token, now), null);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test("no links are issued when the signing secret is missing", () => {
  const previous = process.env.CRON_SECRET;
  delete process.env.CRON_SECRET;
  try {
    assert.equal(signInvoiceLink(BOOKING, USER), null);
    assert.equal(verifyInvoiceLink(BOOKING, "1.2.3"), null);
  } finally {
    if (previous !== undefined) process.env.CRON_SECRET = previous;
  }
});

test("a document link can't be used for an invoice, or for another document", async () => {
  const { signDownloadLink, verifyDownloadLink } = await import("../../lib/invoices/invoice-link");
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = "test-secret";
  try {
    const now = Date.UTC(2026, 11, 17, 12);
    const token = signDownloadLink("document", BOOKING, USER, now);
    assert.equal(verifyDownloadLink("document", BOOKING, token, now), USER);
    assert.equal(verifyDownloadLink("invoice", BOOKING, token, now), null);
    assert.equal(verifyDownloadLink("document", OTHER_BOOKING, token, now), null);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});
