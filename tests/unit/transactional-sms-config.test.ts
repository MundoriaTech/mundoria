import assert from "node:assert/strict";
import { test } from "node:test";
import { optedInMobile, ukSmsNumber } from "../../lib/notifications/booking-sms-preferences";
import { bookingSmsBody } from "../../lib/notifications/booking-sms";
import { bookingSmsConfig, transactionalSmsSender, transactionalSmsConfigured } from "../../lib/notifications/sms-config";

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

const env = {
  NODE_ENV: "production",
  VERCEL_ENV: "production",
  TWILIO_CUSTOMER_SMS_ENABLED: "true",
  TWILIO_ACCOUNT_SID: "AC" + "0".repeat(32),
  TWILIO_SMS_API_KEY_SID: "SK" + "1".repeat(32),
  TWILIO_SMS_API_KEY_SECRET: "offline-test-only",
  TWILIO_SMS_FROM: "Mundoria",
};

test("booking texts require explicit production enablement and a dedicated key", () => {
  assert.equal(bookingSmsConfig({}), null);
  for (const changed of [
    { TWILIO_CUSTOMER_SMS_ENABLED: "" },
    { TWILIO_CUSTOMER_SMS_ENABLED: "false" },
    { NODE_ENV: "development" },
    { VERCEL_ENV: "preview" },
    { TWILIO_ACCOUNT_SID: "malformed" },
    { TWILIO_SMS_API_KEY_SID: "" },
    { TWILIO_SMS_API_KEY_SECRET: "", TWILIO_AUTH_TOKEN: "legacy" },
    { TWILIO_SMS_FROM: "", TWILIO_PHONE_NUMBER: "+447700900123" },
    { TWILIO_SMS_MESSAGING_SERVICE_SID: "bad" },
  ]) assert.equal(bookingSmsConfig({ ...env, ...changed }), null);
});

test("customer sender is pinned even when using a Messaging Service", () => {
  assert.deepEqual(bookingSmsConfig(env)?.sender, { from: "Mundoria" });
  const sid = "MG" + "2".repeat(32);
  assert.deepEqual(bookingSmsConfig({ ...env, TWILIO_SMS_MESSAGING_SERVICE_SID: sid })?.sender,
    { from: "Mundoria", messagingServiceSid: sid });
});

test("UK mobile formats are normalised without guessing foreign or non-mobile numbers", () => {
  for (const input of ["07700 900123", "+44 (0) 7700 900123", "00447700900123", "447700900123", "7700900123"]) {
    assert.equal(ukSmsNumber(input), "+447700900123");
  }
  for (const input of ["+1 212 555 0100", "0121 000 1000", "07000900123", "07600900123", "07700", "++447700900123", "07700abc900123", ""]) {
    assert.equal(ukSmsNumber(input), null);
  }
});

test("default on, changed mobile, malformed consent or opt-out cannot authorise a booking text", () => {
  const phone = "+447700900123";
  const booking_sms = { phone, optedInAt: "2026-12-13T12:00:00Z" };
  assert.equal(optedInMobile(phone, { sms: true }), null);
  assert.equal(optedInMobile(phone, { sms: false, booking_sms }), null);
  assert.equal(optedInMobile("+447700900124", { sms: true, booking_sms }), null);
  assert.equal(optedInMobile(phone, { sms: true, booking_sms: { phone, optedInAt: "" } }), null);
  assert.equal(optedInMobile("07700 900123", { sms: true, booking_sms }), phone);
});

test("every customer update includes a non-reply opt-out and fits a single GSM segment", () => {
  for (const event of ["requested", "accepted", "en_route", "extra_time", "no_cleaner"] as const) {
    const body = bookingSmsBody(event);
    assert.match(body, /^Mundoria: [A-Za-z0-9 .,'/-]+ Stop texts: https:\/\/www\.mundoria\.co\.uk\/profile$/);
    assert.ok(body.length <= 160);
  }
});
