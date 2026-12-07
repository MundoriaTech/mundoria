#!/usr/bin/env node
/**
 * Turn off Vercel Authentication (SSO) and password protection so Preview
 * URLs are publicly shareable. Requires a token with access to the mundoriauk
 * team:
 *
 *   VERCEL_TOKEN=… node scripts/disable-preview-protection.mjs
 *
 * Optional overrides:
 *   VERCEL_PROJECT_ID / VERCEL_PROJECT   (default: mundoria)
 *   VERCEL_TEAM_ID / VERCEL_TEAM_SLUG    (default slug: mundoriauk)
 */

const token = process.env.VERCEL_TOKEN?.trim();
if (!token) {
  console.error("Set VERCEL_TOKEN to a token that can manage mundoriauk/mundoria.");
  process.exit(1);
}

const teamSlug = process.env.VERCEL_TEAM_SLUG?.trim() || "mundoriauk";
const teamId = process.env.VERCEL_TEAM_ID?.trim();
const project = process.env.VERCEL_PROJECT_ID?.trim()
  || process.env.VERCEL_PROJECT?.trim()
  || "mundoria";

async function api(path, { method = "GET", body } = {}) {
  const url = new URL(`https://api.vercel.com${path}`);
  if (teamId) url.searchParams.set("teamId", teamId);
  else url.searchParams.set("slug", teamSlug);
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error?.message || response.statusText;
    throw new Error(`${method} ${path}: ${message}`);
  }
  return data;
}

const before = await api(`/v9/projects/${encodeURIComponent(project)}`);
console.log("Before:", {
  name: before.name,
  id: before.id,
  ssoProtection: before.ssoProtection,
  passwordProtection: before.passwordProtection,
});

const after = await api(`/v9/projects/${encodeURIComponent(project)}`, {
  method: "PATCH",
  body: {
    ssoProtection: null,
    passwordProtection: null,
  },
});

console.log("After:", {
  name: after.name,
  id: after.id,
  ssoProtection: after.ssoProtection,
  passwordProtection: after.passwordProtection,
});
console.log("Preview deployments are now public (no Vercel login).");
