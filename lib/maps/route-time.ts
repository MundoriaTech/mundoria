import { getDistanceInMetres } from "@/lib/maps/distance";
import { getGeoapifyApiKey } from "@/lib/maps/geoapify";

export type RouteTimeResult = {
  distanceMetres: number;
  mapsFailed: boolean;
  routeMinutes: number | null;
  source: "haversine_fallback" | "route";
};

/**
 * Driving route minutes between two points via Geoapify.
 * Falls back to straight-line distance when the maps key is missing or the
 * request fails (ADM-06.03).
 */
export async function routeTimeMinutes(input: {
  fromLat: number;
  fromLon: number;
  mode?: "drive" | "walk" | "bicycle";
  toLat: number;
  toLon: number;
}): Promise<RouteTimeResult> {
  const straight = getDistanceInMetres(
    input.fromLat,
    input.fromLon,
    input.toLat,
    input.toLon,
  );
  const key = getGeoapifyApiKey();
  if (!key) {
    return {
      distanceMetres: Math.round(straight),
      mapsFailed: true,
      routeMinutes: null,
      source: "haversine_fallback",
    };
  }

  try {
    const url = new URL("https://api.geoapify.com/v1/routing");
    url.searchParams.set(
      "waypoints",
      `${input.fromLat},${input.fromLon}|${input.toLat},${input.toLon}`,
    );
    url.searchParams.set("mode", input.mode ?? "drive");
    url.searchParams.set("apiKey", key);
    const response = await fetch(url.toString(), { cache: "no-store" });
    if (!response.ok) {
      return {
        distanceMetres: Math.round(straight),
        mapsFailed: true,
        routeMinutes: null,
        source: "haversine_fallback",
      };
    }
    const data = (await response.json()) as {
      features?: Array<{
        properties?: { distance?: number; time?: number };
      }>;
    };
    const props = data.features?.[0]?.properties;
    const seconds = props?.time;
    const metres = props?.distance;
    if (typeof seconds !== "number" || !Number.isFinite(seconds)) {
      return {
        distanceMetres: Math.round(straight),
        mapsFailed: true,
        routeMinutes: null,
        source: "haversine_fallback",
      };
    }
    return {
      distanceMetres:
        typeof metres === "number" && Number.isFinite(metres)
          ? Math.round(metres)
          : Math.round(straight),
      mapsFailed: false,
      routeMinutes: Math.max(1, Math.round(seconds / 60)),
      source: "route",
    };
  } catch {
    return {
      distanceMetres: Math.round(straight),
      mapsFailed: true,
      routeMinutes: null,
      source: "haversine_fallback",
    };
  }
}

/** Rough walking/biking modes from cleaner transport preferences. */
export function routingModeFromTransport(
  modes: string[],
): "drive" | "walk" | "bicycle" {
  if (modes.includes("car") || modes.includes("public") || modes.includes("other")) {
    return "drive";
  }
  if (modes.includes("bike")) return "bicycle";
  if (modes.includes("walk")) return "walk";
  return "drive";
}
