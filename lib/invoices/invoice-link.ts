import { createHmac, timingSafeEqual } from "node:crypto";

/** How long an app invoice link works once issued. */
export const INVOICE_LINK_TTL_MS = 10 * 60 * 1000;

function secret() {
  return process.env.CRON_SECRET?.trim() || null;
}

function signature(bookingId: string, userId: string, expires: number, key: string) {
  return createHmac("sha256", key)
    .update(`invoice:${bookingId}:${userId}:${expires}`)
    .digest("base64url");
}

/**
 * A short-lived token so the app can open a customer's invoice PDF in the
 * phone's browser, which can't send the app's sign-in. Bound to one booking
 * and one customer.
 */
export function signInvoiceLink(bookingId: string, userId: string, now = Date.now()) {
  const key = secret();
  if (!key) return null;
  const expires = now + INVOICE_LINK_TTL_MS;
  return `${expires}.${userId}.${signature(bookingId, userId, expires, key)}`;
}

/** The customer id the token was issued to, or null if it's invalid or expired. */
export function verifyInvoiceLink(bookingId: string, token: string | null | undefined, now = Date.now()) {
  const key = secret();
  if (!key || !token) return null;
  const [expiresRaw, userId, given] = token.split(".");
  const expires = Number(expiresRaw);
  if (!userId || !given || !Number.isFinite(expires) || expires < now) return null;
  const expected = Buffer.from(signature(bookingId, userId, expires, key));
  const actual = Buffer.from(given);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return userId;
}
