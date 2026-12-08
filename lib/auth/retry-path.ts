import { safeRedirectPath } from "@/lib/auth/redirects";

/** Recover the destination after password setup, without treating it as sign-in. */
export function authReturnDestination(next: string | null | undefined) {
  const safe = safeRedirectPath(next ?? null, "");
  if (!safe) return "";
  const url = new URL(safe, "https://mundoria.invalid");
  return url.pathname === "/update-password"
    ? safeRedirectPath(url.searchParams.get("next"), "")
    : safe;
}

export function authRetryPath(
  next: string | null | undefined,
  options: { recovery?: boolean; expired?: boolean } = {},
) {
  const destination = authReturnDestination(next);
  const params = new URLSearchParams();
  if (destination) params.set("redirectTo", destination);
  if (options.recovery) {
    params.set("expired", "1");
    return `/forgot-password?${params}`;
  }
  params.set("error", options.expired
    ? "That link has expired or was already used. Sign in or reset your password to continue your booking."
    : "We couldn’t complete sign-in. Please try again; your booking details are saved.");
  return `/login?${params}`;
}
