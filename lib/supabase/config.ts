export const SUPABASE_PUBLIC_ENV_VARS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
] as const;

export function hasSupabasePublicConfig() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim(),
  );
}

export function missingSupabasePublicConfig() {
  return SUPABASE_PUBLIC_ENV_VARS.filter(
    (name) => !process.env[name]?.trim(),
  );
}

/** Vercel Preview deployments — must stay shareable without setup walls. */
export function isVercelPreviewDeployment() {
  return process.env.VERCEL_ENV === "preview";
}

/**
 * Guest CTAs (Book, Login, Apply) may use real app routes.
 * On Preview we never send people to the Connect Supabase screen even when
 * Preview env vars are incomplete.
 */
export function canBrowseAppRoutes() {
  return hasSupabasePublicConfig() || isVercelPreviewDeployment();
}

/** Prefer the real route; only local unset env still lands on /setup. */
export function appRouteOrSetup(href: string) {
  return canBrowseAppRoutes() ? href : "/setup";
}
