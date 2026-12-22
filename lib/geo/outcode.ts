import { geocodeAddress } from "@/lib/geo/geocode";

/**
 * Postcode-district (outward code) helpers for cleaner working areas.
 *
 * Working areas are stored as outward codes (B15, WV10). Matching measures the
 * distance from each area's centre to a booking, so every area needs
 * coordinates. postcodes.io gives the official district centre; Geoapify is
 * the fallback.
 */

export type AreaPoint = { latitude: number; longitude: number; postcode_prefix: string };

const OUTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]?$/;
const cache = new Map<string, { latitude: number; longitude: number } | null>();

export function isOutcode(value: string) {
  return OUTCODE_RE.test(value.trim().toUpperCase().replace(/\s+/g, ""));
}

async function getJson(url: string, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { cache: "no-store", signal: controller.signal });
    if (!response.ok) return null;
    return (await response.json()) as { result?: unknown };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Centre of a postcode district, e.g. B15 → Edgbaston. Null when unknown or offline. */
export async function outcodeCentre(code: string) {
  const outcode = code.trim().toUpperCase().replace(/\s+/g, "");
  if (!isOutcode(outcode)) return null;
  if (cache.has(outcode)) return cache.get(outcode) ?? null;
  const data = await getJson(`https://api.postcodes.io/outcodes/${encodeURIComponent(outcode)}`);
  const result = data?.result as { latitude?: number; longitude?: number } | undefined;
  const point =
    typeof result?.latitude === "number" && typeof result?.longitude === "number"
      ? { latitude: result.latitude, longitude: result.longitude }
      : null;
  if (!point && !data) {
    // postcodes.io unreachable: try Geoapify, but don't cache a failure.
    const hit = await geocodeAddress(`${outcode}, United Kingdom`);
    return hit ? { latitude: hit.lat, longitude: hit.lon } : null;
  }
  cache.set(outcode, point);
  return point;
}

/**
 * Turn what a cleaner typed (a district, a full postcode or a town name such as
 * "Sutton Coldfield") into a postcode district with coordinates.
 */
export async function resolveWorkingArea(input: string): Promise<AreaPoint | null> {
  const text = input.trim().toUpperCase().replace(/\s+/g, " ");
  if (!text) return null;
  const outward = text.includes(" ") ? text.split(" ")[0]! : text.match(/^([A-Z]{1,2}\d[A-Z\d]?)(\d[A-Z]{2})?$/)?.[1];
  if (outward && isOutcode(outward)) {
    const centre = await outcodeCentre(outward);
    return centre ? { ...centre, postcode_prefix: outward } : null;
  }
  // A place name: find it, then the district it sits in.
  const places = await getJson(`https://api.postcodes.io/places?q=${encodeURIComponent(input.trim())}&limit=1`);
  const place = (places?.result as Array<{ latitude?: number; longitude?: number }> | undefined)?.[0];
  if (typeof place?.latitude !== "number" || typeof place?.longitude !== "number") return null;
  const near = await getJson(
    `https://api.postcodes.io/outcodes?lon=${place.longitude}&lat=${place.latitude}&radius=5000&limit=1`,
  );
  const district = (near?.result as Array<{ outcode?: string; latitude?: number; longitude?: number }> | undefined)?.[0];
  if (!district?.outcode || typeof district.latitude !== "number" || typeof district.longitude !== "number") return null;
  return { latitude: district.latitude, longitude: district.longitude, postcode_prefix: district.outcode };
}

type AreaRow = { id?: string; latitude: number | string | null; longitude: number | string | null; postcode_prefix: string | null };

/** Fill in missing coordinates on a cleaner's areas (in place). Returns the rows that changed. */
export async function fillAreaCoordinates<T extends AreaRow>(rows: T[]) {
  const changed: T[] = [];
  await Promise.all(
    rows.map(async (row) => {
      if (row.latitude != null && row.longitude != null) return;
      if (!row.postcode_prefix) return;
      const point = await resolveWorkingArea(row.postcode_prefix);
      if (!point) return;
      row.latitude = point.latitude;
      row.longitude = point.longitude;
      row.postcode_prefix = point.postcode_prefix;
      changed.push(row);
    }),
  );
  return changed;
}
