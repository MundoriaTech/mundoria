import assert from "node:assert/strict";
import test from "node:test";

import { appVersionsSchema, normalizeAppVersions, publicAppConfig } from "../../lib/mobile/app-versions";

test("no minimum by default, Play links filled in", () => {
  const config = publicAppConfig(normalizeAppVersions(undefined));
  assert.equal(config.customer.minVersion, null);
  assert.equal(config.pro.minVersion, null);
  assert.equal(config.customer.androidUrl, "https://play.google.com/store/apps/details?id=uk.co.mundoria.app");
  assert.equal(config.pro.androidUrl, "https://play.google.com/store/apps/details?id=uk.co.mundoria.pro");
  assert.equal(config.customer.iosUrl, null);
});

test("versions must look like 1.2.0", () => {
  assert.equal(appVersionsSchema.safeParse({ customer_min_version: "1.2" }).success, false);
  assert.equal(appVersionsSchema.safeParse({ customer_min_version: "1.2.0" }).success, true);
  assert.equal(appVersionsSchema.safeParse({ customer_ios_url: "http://apps.apple.com/x" }).success, false);
});

test("bad stored data never blocks the apps", () => {
  assert.equal(publicAppConfig(normalizeAppVersions({ customer_min_version: 7 })).customer.minVersion, null);
});
