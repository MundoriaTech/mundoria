import assert from "node:assert/strict";
import test from "node:test";

import {
  isMetaPaidTraffic,
  shouldSkipFreeHourPopup,
} from "../../lib/marketing/free-hour-popup";

test("skips the real Meta 20% offer path (not only the old redirect)", () => {
  assert.equal(
    shouldSkipFreeHourPopup({ pathname: "/offers/20-off-first-clean" }),
    true,
  );
  assert.equal(
    shouldSkipFreeHourPopup({ pathname: "/20-off-first-clean" }),
    true,
  );
  assert.equal(
    shouldSkipFreeHourPopup({ pathname: "/book-2-get-1-free" }),
    true,
  );
});

test("skips when first-touch landing was the 20% offer page", () => {
  assert.equal(
    shouldSkipFreeHourPopup({
      landingPath: "/offers/20-off-first-clean",
      pathname: "/",
    }),
    true,
  );
});

test("skips Meta paid homepage traffic so the free-hour popup cannot steal it", () => {
  assert.equal(isMetaPaidTraffic("fb", "paid"), true);
  assert.equal(isMetaPaidTraffic("ig", "paid"), true);
  assert.equal(isMetaPaidTraffic("paid", "meta"), true);
  assert.equal(isMetaPaidTraffic("google", "organic"), false);

  assert.equal(
    shouldSkipFreeHourPopup({
      pathname: "/",
      utmMedium: "paid",
      utmSource: "fb",
    }),
    true,
  );
  assert.equal(
    shouldSkipFreeHourPopup({
      pathname: "/",
      utmMedium: "organic",
      utmSource: "google",
    }),
    false,
  );
});
