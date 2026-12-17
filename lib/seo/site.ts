import type { Metadata } from "next";

export const SITE_NAME = "Mundoria";
export const SITE_TAGLINE =
  "Book trusted UK cleaning professionals for homes, workplaces and short-term rentals.";
const rawSupportEmail =
  process.env.SUPPORT_EMAIL?.trim() || "hello@mundoria.co.uk";
export const SUPPORT_EMAIL = /cleanscape/i.test(rawSupportEmail)
  ? "hello@mundoria.co.uk"
  : rawSupportEmail;
export const DEFAULT_OG_IMAGE = "/images/brand/mundoria-share.png";

/** Canonical public host. Apex mundoria.co.uk redirects to www. */
const CANONICAL_SITE_URL = "https://www.mundoria.co.uk";

const RETIRED_HOSTS = new Set([
  "cleanscapeuk.com",
  "www.cleanscapeuk.com",
  "mundoria.com",
  "www.mundoria.com",
]);

function configuredHost(url: string) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function isRetiredPublicHost(hostname: string) {
  return RETIRED_HOSTS.has(hostname.toLowerCase());
}

export function getSiteUrl() {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
  if (configured) {
    const host = configuredHost(configured);
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host.endsWith(".vercel.app")
    ) {
      return configured;
    }
    if (
      host === "mundoria.co.uk" ||
      host === "www.mundoria.co.uk" ||
      isRetiredPublicHost(host)
    ) {
      return CANONICAL_SITE_URL;
    }
  }
  if (process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return CANONICAL_SITE_URL;
}

export function absoluteUrl(path = "/") {
  const base = getSiteUrl();
  if (!path || path === "/") return base;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

/** One brand mention, avoids `Title | Mundoria | Mundoria` from the root template. */
export function brandedTitle(title: string) {
  const trimmed = title.trim();
  if (/\bMundoria\b/i.test(trimmed)) return trimmed;
  const branded = `${trimmed} | ${SITE_NAME}`;
  // Drop the brand suffix rather than let Google cut the title off.
  return branded.length > MAX_TITLE_LENGTH ? trimmed : branded;
}

/**
 * Last meaningful change to the programmatic marketing pages (services,
 * areas, guides, legal). Bump this when their content or templates change,
 * so sitemap `lastmod` stays truthful.
 */
export const MARKETING_CONTENT_UPDATED_AT = "2026-12-13";

/** Titles longer than this are cut off in Google results. */
export const MAX_TITLE_LENGTH = 60;

/** Meta descriptions shorter than this read as thin; pad with a fallback. */
export const MIN_DESCRIPTION_LENGTH = 110;

/** Join a short description with extra context until it is a useful length. */
export function fullDescription(primary: string, ...extras: string[]) {
  let text = primary.trim();
  for (const extra of extras) {
    if (text.length >= MIN_DESCRIPTION_LENGTH) break;
    const next = extra.trim();
    if (!next) continue;
    text = `${text.replace(/[.\s]*$/, ".")} ${next}`;
  }
  return text;
}

/** Meta descriptions longer than this are cut off in Google results. */
export const MAX_DESCRIPTION_LENGTH = 160;

/** Keep a meta description within the limit, cut at a word boundary. */
export function clampDescription(text: string, max = MAX_DESCRIPTION_LENGTH) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[,.;:\s]+$/, "")}…`;
}

/** The same logo card for inherited layout tags and page-specific metadata. */
export function socialShareImage() {
  return {
    url: absoluteUrl(DEFAULT_OG_IMAGE),
    alt: SITE_NAME,
    type: "image/png",
    width: 1200,
    height: 630,
  };
}

export function buildPageMetadata({
  title,
  description: rawDescription,
  path = "/",
  noIndex = false,
}: {
  description: string;
  noIndex?: boolean;
  path?: string;
  title: string;
}): Metadata {
  // Blog excerpts and generated place copy can run long; clamp them all here.
  const description = clampDescription(rawDescription);
  const url = absoluteUrl(path);
  const image = socialShareImage();
  const resolvedTitle = brandedTitle(title);

  return {
    alternates: { canonical: url },
    description,
    openGraph: {
      description,
      images: [image],
      locale: "en_GB",
      siteName: SITE_NAME,
      title: resolvedTitle,
      type: "website",
      url,
    },
    robots: noIndex
      ? { follow: false, index: false }
      : { follow: true, index: true },
    title: { absolute: resolvedTitle },
    twitter: {
      card: "summary_large_image",
      description,
      images: [image],
      title: resolvedTitle,
    },
  };
}

/** Metadata for signed-in / transactional surfaces that must not be indexed. */
export function buildPrivateMetadata(title: string): Metadata {
  return {
    robots: { follow: false, index: false },
    title,
  };
}
