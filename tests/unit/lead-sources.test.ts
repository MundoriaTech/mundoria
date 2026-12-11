import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildLeadSourcesSnapshot,
  classifyChannel,
  classifyPromo,
  rawSourceLabel,
} from "../../lib/admin/lead-sources";

function row(
  partial: Partial<{
    booked_at: string | null;
    created_at: string;
    id: string;
    source: string | null;
    utm_campaign: string | null;
    utm_medium: string | null;
    utm_source: string | null;
  }>,
) {
  return {
    booked_at: null,
    created_at: "2026-12-01T12:00:00.000Z",
    id: "lead-1",
    source: null,
    utm_campaign: null,
    utm_medium: null,
    utm_source: null,
    ...partial,
  };
}

test("classifies Google and Meta from UTMs and known offer sources", () => {
  assert.equal(
    classifyChannel(row({ utm_source: "google", utm_medium: "cpc" })),
    "google",
  );
  assert.equal(classifyChannel(row({ source: "meta-20-off" })), "meta");
  assert.equal(
    classifyChannel(row({ utm_source: "facebook", utm_medium: "paid_social" })),
    "meta",
  );
  assert.equal(classifyChannel(row({ source: "book-2-get-1-free" })), "promo_landing");
  assert.equal(classifyChannel(row({ source: "signup" })), "website_signup");
});

test("classifies promo / offer types from lead source tags", () => {
  assert.equal(classifyPromo(row({ source: "meta-20-off" })), "meta_20_off");
  assert.equal(classifyPromo(row({ source: "site-popup-1h-free" })), "site_popup");
  assert.equal(classifyPromo(row({ source: "book-2-get-1-free" })), "free_hour");
  assert.equal(classifyPromo(row({ source: "signup" })), "none");
});

test("raw source tags get a readable label", () => {
  assert.equal(rawSourceLabel("meta-20-off"), "Meta 20% off page");
  assert.equal(rawSourceLabel("site-popup-1h-free"), "Site free-hour popup");
  assert.equal(rawSourceLabel("custom-tag"), "custom-tag");
});

test("snapshot can hide Meta leads for restricted admins", () => {
  const snapshot = buildLeadSourcesSnapshot(
    [
      row({ id: "1", source: "meta-20-off" }),
      row({ id: "2", source: "signup" }),
    ],
    { includeMeta: false },
  );
  assert.equal(snapshot.totals.leads, 1);
  assert.equal(snapshot.byChannel[0]?.key, "website_signup");
});
