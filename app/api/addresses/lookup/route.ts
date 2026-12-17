import { NextResponse } from "next/server";

import { getGeoapifyApiKey, type GeoapifyAutocompleteResponse } from "@/lib/maps/geoapify";
import { getRequestUser } from "@/lib/supabase/request-client";

export const dynamic = "force-dynamic";

/**
 * App: UK address suggestions for the booking address step, using the same
 * Geoapify search as the website. Signed-in only, so it isn't an open proxy.
 */
export async function GET(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });

  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length < 3) return NextResponse.json({ suggestions: [] });
  const apiKey = getGeoapifyApiKey();
  if (!apiKey) return NextResponse.json({ error: "Address search is unavailable." }, { status: 503 });

  const url = new URL("https://api.geoapify.com/v1/geocode/autocomplete");
  url.searchParams.set("apiKey", apiKey);
  url.searchParams.set("filter", "countrycode:gb");
  url.searchParams.set("format", "geojson");
  url.searchParams.set("limit", "6");
  url.searchParams.set("text", query.slice(0, 200));

  const response = await fetch(url, { cache: "no-store" }).catch(() => null);
  if (!response?.ok) {
    return NextResponse.json({ error: "Address search is unavailable. Please try again." }, { status: 502 });
  }
  const data = (await response.json()) as GeoapifyAutocompleteResponse;
  const suggestions = (data.features ?? [])
    .map(({ properties: p }) => {
      const street = [p.housenumber, p.street].filter(Boolean).join(" ").trim();
      return {
        city: p.city ?? "",
        label: p.formatted ?? p.address_line1 ?? "",
        line1: street || p.address_line1 || "",
        postcode: p.postcode ?? "",
      };
    })
    .filter((row) => row.line1 && row.postcode);
  return NextResponse.json({ suggestions });
}
