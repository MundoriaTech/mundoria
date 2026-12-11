/**
 * When the free-hour site popup should stay closed so it does not steal
 * Meta 20% (or other dedicated offer) traffic into `site-popup-1h-free`.
 */

const SKIP_EXACT = new Set([
  "/book-2-get-1-free",
  "/20-off-first-clean",
  "/offers/20-off-first-clean",
]);

export function shouldSkipFreeHourPopup({
  landingPath,
  pathname,
  utmMedium,
  utmSource,
}: {
  landingPath?: string | null;
  pathname: string;
  utmMedium?: string | null;
  utmSource?: string | null;
}) {
  if (SKIP_EXACT.has(pathname)) return true;
  if (pathname.startsWith("/offers/")) return true;

  const firstTouch = (landingPath ?? "").split("?")[0] || "";
  if (SKIP_EXACT.has(firstTouch) || firstTouch.startsWith("/offers/")) return true;

  // Meta paid ads have their own landing pages. Showing the free-hour popup on
  // the homepage (or elsewhere) with those UTMs rewrites the lead as
  // site-popup-1h-free and drops them out of Meta 20% reporting + discount.
  if (isMetaPaidTraffic(utmSource, utmMedium)) return true;

  return false;
}

export function isMetaPaidTraffic(
  utmSource?: string | null,
  utmMedium?: string | null,
) {
  const source = (utmSource ?? "").trim().toLowerCase();
  const medium = (utmMedium ?? "").trim().toLowerCase();
  if (!source && !medium) return false;

  const metaToken = /(^|[^a-z])(fb|ig|facebook|instagram|meta)([^a-z]|$)/;
  const paidToken = /(^|[^a-z])(paid|cpc|ppc|paid_social|paidsocial)([^a-z]|$)/;

  if (source === "paid" && medium === "meta") return true;
  if (medium === "meta" && paidToken.test(source)) return true;
  if (metaToken.test(source) && (paidToken.test(medium) || medium === "paid")) {
    return true;
  }
  if (metaToken.test(medium) && paidToken.test(source)) return true;
  return false;
}
