/** The legacy sms flag defaults to true. It is not permission to send. */
export type BookingSmsConsent = { phone: string; optedInAt: string };

export function ukSmsNumber(raw?: string | null): string | null {
  const value = raw?.trim().replace(/[\s().-]/g, "") ?? "";
  // Only UK mobile ranges. Reject international, personal and paging numbers.
  const match = /^(?:(?:\+44|0044|44)0?|0)?(7[1-57-9]\d{8})$/.exec(value);
  return match ? "+44" + match[1] : null;
}

export function optedInMobile(
  phone?: string | null,
  prefs?: { sms?: boolean; booking_sms?: BookingSmsConsent | null } | null,
): string | null {
  const to = ukSmsNumber(phone);
  const record = prefs?.booking_sms;
  if (!to || prefs?.sms !== true || record?.phone !== to) return null;
  return typeof record.optedInAt === "string" && Number.isFinite(Date.parse(record.optedInAt)) ? to : null;
}
