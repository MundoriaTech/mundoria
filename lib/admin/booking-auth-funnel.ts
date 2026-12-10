import { createAdminClient } from "@/lib/supabase/admin";

export type BookingAuthFunnel = {
  days: number;
  /** Browsers that reached the sign-in step. */
  reached: number;
  /** Of those: tried to sign in, create an account or use Google. */
  tried: number;
  /** Of those: got in (signed in, account created, or came back signed in). */
  succeeded: number;
  /** Reached the step and never tried anything. */
  leftWithoutTrying: number;
  /** Tried but never got in. */
  triedAndFailed: number;
  /** Most common reasons sign-in / sign-up failed. */
  errors: Array<{ reason: string; count: number }>;
  /** Back on checkout signed in: how much of their booking survived. */
  returns: { full: number; partial: number; none: number };
  needsEmailConfirm: number;
  forgotClicks: number;
};

type Row = { detail: Record<string, unknown> | null; event: string; session_id: string };

/** Sign-in step summary for admin › Abandoned bookings (booking_auth_events). */
export async function loadBookingAuthFunnel(days = 14): Promise<BookingAuthFunnel | null> {
  const since = new Date(Date.now() - days * 24 * 60 * 60_000).toISOString();
  const { data, error } = await createAdminClient()
    .from("booking_auth_events")
    .select("session_id,event,detail")
    .gte("created_at", since)
    .order("created_at", { ascending: true })
    .limit(20_000);
  if (error) return null;
  return summariseBookingAuth((data ?? []) as Row[], days);
}

export function summariseBookingAuth(rows: Row[], days: number): BookingAuthFunnel {
  const sessions = new Map<string, Set<string>>();
  const errors = new Map<string, number>();
  const returns = { full: 0, none: 0, partial: 0 };
  let needsEmailConfirm = 0;
  let forgotClicks = 0;
  for (const row of rows) {
    const events = sessions.get(row.session_id) ?? new Set<string>();
    events.add(row.event);
    sessions.set(row.session_id, events);
    if (row.event === "signin_error" || row.event === "signup_error") {
      const reason = String(row.detail?.reason ?? "unknown");
      errors.set(reason, (errors.get(reason) ?? 0) + 1);
    }
    if (row.event === "checkout_return") {
      const restored = String(row.detail?.restored ?? "");
      if (restored === "full" || restored === "partial" || restored === "none") returns[restored] += 1;
    }
    if (row.event === "signup_needs_confirm") needsEmailConfirm += 1;
    if (row.event === "forgot_click") forgotClicks += 1;
  }

  const TRY = ["signin_submit", "signup_submit", "oauth_start"];
  const WIN = ["signin_success", "signup_success", "checkout_return"];
  let reached = 0;
  let tried = 0;
  let succeeded = 0;
  for (const events of Array.from(sessions.values())) {
    if (!events.has("gate_view")) continue;
    reached += 1;
    const didTry = TRY.some((event) => events.has(event));
    const won = WIN.some((event) => events.has(event));
    if (didTry || won) tried += 1;
    if (won) succeeded += 1;
  }
  return {
    days,
    errors: Array.from(errors.entries())
      .map(([reason, count]) => ({ count, reason }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
    forgotClicks,
    leftWithoutTrying: reached - tried,
    needsEmailConfirm,
    reached,
    returns,
    succeeded,
    tried,
    triedAndFailed: tried - succeeded,
  };
}
