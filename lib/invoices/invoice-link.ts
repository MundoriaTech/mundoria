import { createHmac, timingSafeEqual } from "node:crypto";

/** How long an app download link works once issued. */
export const INVOICE_LINK_TTL_MS = 10 * 60 * 1000;

/** What a signed link opens: a booking's invoice, or one financial document. */
export type DownloadLinkKind = "invoice" | "document";

function secret() {
  return process.env.CRON_SECRET?.trim() || null;
}

function signature(kind: DownloadLinkKind, id: string, userId: string, expires: number, key: string) {
  return createHmac("sha256", key)
    .update(`${kind}:${id}:${userId}:${expires}`)
    .digest("base64url");
}

/**
 * A short-lived token so the app can open a customer's PDF in the phone's
 * browser, which can't send the app's sign-in. Bound to one item and one
 * person.
 */
export function signDownloadLink(kind: DownloadLinkKind, id: string, userId: string, now = Date.now()) {
  const key = secret();
  if (!key) return null;
  const expires = now + INVOICE_LINK_TTL_MS;
  return `${expires}.${userId}.${signature(kind, id, userId, expires, key)}`;
}

/** The person the token was issued to, or null if it's invalid or expired. */
export function verifyDownloadLink(
  kind: DownloadLinkKind,
  id: string,
  token: string | null | undefined,
  now = Date.now(),
) {
  const key = secret();
  if (!key || !token) return null;
  const [expiresRaw, userId, given] = token.split(".");
  const expires = Number(expiresRaw);
  if (!userId || !given || !Number.isFinite(expires) || expires < now) return null;
  const expected = Buffer.from(signature(kind, id, userId, expires, key));
  const actual = Buffer.from(given);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return userId;
}

export function signInvoiceLink(bookingId: string, userId: string, now = Date.now()) {
  return signDownloadLink("invoice", bookingId, userId, now);
}

export function verifyInvoiceLink(bookingId: string, token: string | null | undefined, now = Date.now()) {
  return verifyDownloadLink("invoice", bookingId, token, now);
}
