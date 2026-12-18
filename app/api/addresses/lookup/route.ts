import { NextResponse } from "next/server";

import { getGeoapifyApiKey, type GeoapifyAutocompleteResponse } from "@/lib/maps/geoapify";

export const dynamic = "force-dynamic";

/**
 * App: UK address suggestions for the booking address step, using the same
 * Geoapify search (and public key) as the website's address box, which also
 * works before sign-in.
 */
export async function GET(request: Request) {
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
        formatted: p.formatted ?? "",
        housenumber: p.housenumber ?? "",
        label: p.formatted ?? p.address_line1 ?? "",
        lat: Number.isFinite(p.lat) ? p.lat : null,
        line1: street || p.address_line1 || "",
        line2: p.address_line2 ?? "",
        lon: Number.isFinite(p.lon) ? p.lon : null,
        postcode: p.postcode ?? "",
        street: p.street ?? "",
      };
    })
    .filter((row) => row.line1 && row.postcode);
  // What the customer typed, parsed by Geoapify: the app uses it like the
  // website does when the picked suggestion has no house number.
  const parsed = data.query?.parsed;
  const typed = { housenumber: parsed?.housenumber ?? "", street: parsed?.street ?? "" };
  return NextResponse.json({ suggestions, typed });
}
