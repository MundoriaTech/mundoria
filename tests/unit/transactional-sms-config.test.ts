import assert from "node:assert/strict";
import { test } from "node:test";
import { transactionalSmsSender, transactionalSmsConfigured } from "../../lib/notifications/sms-config";

test("branded SMS sender does not overwrite voice number", () => {
  assert.deepEqual(transactionalSmsSender({ TWILIO_SMS_FROM: "Mundoria", TWILIO_PHONE_NUMBER: "+447700900123" }), { from: "Mundoria" });
});
test("legacy phone sender remains compatible", () => {
  assert.deepEqual(transactionalSmsSender({ TWILIO_PHONE_NUMBER: "+447700900123" }), { from: "+447700900123" });
});
test("messaging service takes precedence, invalid SID fails closed", () => {
  const sid = "MG" + "a".repeat(32);
  assert.deepEqual(transactionalSmsSender({ TWILIO_SMS_MESSAGING_SERVICE_SID: sid, TWILIO_SMS_FROM: "Mundoria" }), { messagingServiceSid: sid });
  assert.equal(transactionalSmsSender({ TWILIO_SMS_MESSAGING_SERVICE_SID: "invalid", TWILIO_SMS_FROM: "Mundoria" }), null);
});
test("configuration requires credentials and a valid sender", () => {
  assert.equal(transactionalSmsConfigured({ TWILIO_SMS_FROM: "Mundoria" }), false);
  assert.equal(transactionalSmsConfigured({ TWILIO_ACCOUNT_SID: "test", TWILIO_AUTH_TOKEN: "test", TWILIO_SMS_FROM: "Mundoria" }), true);
  assert.equal(transactionalSmsSender({ TWILIO_SMS_FROM: "123456" }), null);
});
