import assert from "node:assert/strict";
import { test } from "node:test";

test("preview skips Connect Supabase CTAs without env vars", async () => {
  process.env.VERCEL_ENV = "preview";
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  // Re-import is not needed; helpers read env at call time.
  const {
    appRouteOrSetup,
    canBrowseAppRoutes,
    isVercelPreviewDeployment,
  } = await import("../../lib/supabase/config");
  assert.equal(isVercelPreviewDeployment(), true);
  assert.equal(canBrowseAppRoutes(), true);
  assert.equal(appRouteOrSetup("/booking/new"), "/booking/new");
});

test("local unset env still points CTAs at setup", async () => {
  process.env.VERCEL_ENV = "development";
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const { appRouteOrSetup, canBrowseAppRoutes } = await import(
    "../../lib/supabase/config"
  );
  assert.equal(canBrowseAppRoutes(), false);
  assert.equal(appRouteOrSetup("/booking/new"), "/setup");
});
