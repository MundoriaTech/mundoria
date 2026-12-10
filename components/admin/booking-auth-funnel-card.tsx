import type { BookingAuthFunnel } from "@/lib/admin/booking-auth-funnel";

const REASONS: Record<string, string> = {
  after_signup_email_not_confirmed: "Account made, sign-in blocked (email not confirmed)",
  after_signup_wrong_password: "Account made, automatic sign-in failed",
  email_not_confirmed: "Email not confirmed",
  email_taken: "Already had an account (sent to sign in)",
  invalid_email: "Invalid email",
  invalid_phone: "Invalid phone number",
  network: "Connection problem",
  not_customer: "Cleaner or staff account",
  other: "Other error",
  rate_limited: "Too many attempts",
  unknown: "Unknown",
  weak_password: "Password too weak",
  wrong_password: "Wrong password",
};

function percent(part: number, whole: number) {
  return whole ? `${Math.round((part / whole) * 100)}%` : "–";
}

/** Where people stop at the booking flow's sign-in step. */
export function BookingAuthFunnelCard({ funnel }: { funnel: BookingAuthFunnel | null }) {
  if (!funnel) return null;
  const tiles = [
    { label: "Reached sign-in", value: String(funnel.reached) },
    { label: "Left without trying", value: `${funnel.leftWithoutTrying} (${percent(funnel.leftWithoutTrying, funnel.reached)})` },
    { label: "Tried but didn't get in", value: `${funnel.triedAndFailed} (${percent(funnel.triedAndFailed, funnel.reached)})` },
    { label: "Got in", value: `${funnel.succeeded} (${percent(funnel.succeeded, funnel.reached)})` },
  ];
  const returned = funnel.returns.full + funnel.returns.partial + funnel.returns.none;
  return (
    <section className="mb-5 rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">Sign-in step, last {funnel.days} days</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        What happens when someone reaches “sign in or create an account” in the booking flow. Anonymous.
      </p>
      {funnel.reached === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No data yet. Tracking started on 10 December 2026.</p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {tiles.map((tile) => (
              <div className="rounded-lg bg-muted/50 p-3" key={tile.label}>
                <p className="text-xs font-medium text-muted-foreground">{tile.label}</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums">{tile.value}</p>
              </div>
            ))}
          </div>
          <div className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <p className="font-medium">Why attempts failed</p>
              {funnel.errors.length ? (
                <ul className="mt-1 space-y-0.5 text-muted-foreground">
                  {funnel.errors.map((error) => (
                    <li key={error.reason}>
                      {REASONS[error.reason] ?? error.reason}: {error.count}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-muted-foreground">No failed attempts.</p>
              )}
            </div>
            <div>
              <p className="font-medium">Came back to checkout signed in</p>
              {returned ? (
                <ul className="mt-1 space-y-0.5 text-muted-foreground">
                  <li>Booking kept: {funnel.returns.full}</li>
                  <li>Partly kept: {funnel.returns.partial}</li>
                  <li>Booking lost, had to start again: {funnel.returns.none}</li>
                </ul>
              ) : (
                <p className="mt-1 text-muted-foreground">None yet (Google, reset-password and confirm-email returns).</p>
              )}
              <p className="mt-2 text-muted-foreground">
                “Forgot password” clicks: {funnel.forgotClicks} · Asked to confirm email first: {funnel.needsEmailConfirm}
              </p>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
