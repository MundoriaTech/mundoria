/**
 * Anonymous events for the booking flow's sign-in step, so we can see where
 * people stop: do they see the form, try, fail (and why), or leave? Stored in
 * booking_auth_events via /api/analytics/booking-auth. Never send emails,
 * names, phone numbers or passwords: only the event, a mode and a reason code.
 */

export const BOOKING_AUTH_EVENTS = [
  /** The sign-in step was shown (detail.mode: ask | create | signin). */
  "gate_view",
  /** The email lookup decided the path (detail.result: signin | create | blocked | invalid | error). */
  "email_checked",
  "signin_submit",
  "signin_error",
  "signin_success",
  "signup_submit",
  "signup_error",
  "signup_success",
  /** Sign-up needs an emailed confirmation before they can pay. */
  "signup_needs_confirm",
  "oauth_start",
  "forgot_click",
  /**
   * Back on checkout signed in after the sign-in step (detail.restored:
   * full | partial | none). "none" means their booking was lost on the way.
   */
  "checkout_return",
] as const;

export type BookingAuthEvent = (typeof BOOKING_AUTH_EVENTS)[number];

/** Short, non-identifying reason for a failed sign-in or sign-up. */
export function authErrorReason(message: string | null | undefined) {
  const text = (message ?? "").toLowerCase();
  if (!text) return "unknown";
  if (text.includes("invalid login credentials") || text.includes("invalid password")) return "wrong_password";
  if (text.includes("email not confirmed") || text.includes("confirm your email")) return "email_not_confirmed";
  if (text.includes("phone")) return "invalid_phone";
  if (text.includes("8+ characters") || text.includes("password should") || text.includes("weak")) return "weak_password";
  if (text.includes("valid email")) return "invalid_email";
  if (text.includes("cleaner account") || text.includes("can’t continue a booking") || text.includes("can't continue a booking")) return "not_customer";
  if (text.includes("rate limit") || text.includes("too many")) return "rate_limited";
  if (text.includes("fetch") || text.includes("network") || text.includes("failed to")) return "network";
  return "other";
}

const SESSION_KEY = "mundoria_booking_auth_sid";
let memorySession: string | null = null;

function sessionId() {
  try {
    const existing = window.localStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const created = crypto.randomUUID();
    window.localStorage.setItem(SESSION_KEY, created);
    return created;
  } catch {
    // Storage blocked: still count the event, just not joined across pages.
    memorySession ??= `mem-${Math.random().toString(36).slice(2, 14)}`;
    return memorySession;
  }
}

/** Fire-and-forget; never throws, never blocks the sign-in. */
export function trackBookingAuth(
  event: BookingAuthEvent,
  detail: Record<string, string | number | boolean | null> = {},
) {
  if (typeof window === "undefined") return;
  try {
    const body = JSON.stringify({ detail, event, session: sessionId() });
    const sent =
      typeof navigator.sendBeacon === "function" &&
      navigator.sendBeacon("/api/analytics/booking-auth", new Blob([body], { type: "application/json" }));
    if (!sent) {
      void fetch("/api/analytics/booking-auth", {
        body,
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        method: "POST",
      }).catch(() => undefined);
    }
  } catch {
    // Analytics must never break booking.
  }
}
