import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { pushApps, pushExternalId } from "../../lib/notifications/push-identity";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

test("push id is stable per person, differs between people and hides the account id", () => {
  process.env.PUSH_ID_SECRET = "secret-one";
  const a = pushExternalId("11111111-1111-1111-1111-111111111111");
  assert.equal(a, pushExternalId("11111111-1111-1111-1111-111111111111"));
  assert.notEqual(a, pushExternalId("22222222-2222-2222-2222-222222222222"));
  assert.ok(a && !a.includes("1111"));
  assert.equal(a?.length, 48);
});

test("push id cannot be worked out without the server secret", () => {
  process.env.PUSH_ID_SECRET = "secret-one";
  const one = pushExternalId("11111111-1111-1111-1111-111111111111");
  process.env.PUSH_ID_SECRET = "secret-two";
  assert.notEqual(one, pushExternalId("11111111-1111-1111-1111-111111111111"));
});

test("push id falls back to the service key and is empty with no secret", () => {
  delete process.env.PUSH_ID_SECRET;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service";
  assert.ok(pushExternalId("u1"));
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  assert.equal(pushExternalId("u1"), null);
});

test("push apps: main and Pro when both are configured, never the same app twice", () => {
  for (const key of ["ONESIGNAL_APP_ID", "ONESIGNAL_REST_API_KEY", "ONESIGNAL_PRO_APP_ID", "ONESIGNAL_PRO_REST_API_KEY"]) {
    delete process.env[key];
  }
  assert.deepEqual(pushApps(), []);
  process.env.ONESIGNAL_APP_ID = "main";
  process.env.ONESIGNAL_REST_API_KEY = "k1";
  assert.deepEqual(pushApps().map((app) => app.name), ["main"]);
  process.env.ONESIGNAL_PRO_APP_ID = "pro";
  process.env.ONESIGNAL_PRO_REST_API_KEY = "k2";
  assert.deepEqual(pushApps().map((app) => app.name), ["main", "pro"]);
  process.env.ONESIGNAL_PRO_APP_ID = "main";
  assert.deepEqual(pushApps().map((app) => app.name), ["main"]);
});
