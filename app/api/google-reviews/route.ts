import { NextResponse } from "next/server";

import { getGooglePlaceReviewsWithStatus } from "@/lib/google/place-reviews";

/**
 * Refresh hourly. Without this the route is frozen at build time, so a deploy
 * built before GOOGLE_PLACES_API_KEY was set would serve no reviews forever.
 */
export const revalidate = 3600;

export async function GET() {
  const { correctPlaceId, http, listingName, reviews, status } = await getGooglePlaceReviewsWithStatus();
  if (!reviews) {
    // A coarse reason code (no keys or Google messages) so a missing listing
    // can be diagnosed from the live site. listingName is the public business
    // name Google returned when it isn't Mundoria.
    return NextResponse.json({ http, listingName: listingName ?? undefined, reviews: null, status });
  }
  // Place IDs are public; this flags a mis-set GOOGLE_PLACE_ID to fix in Vercel.
  return NextResponse.json(correctPlaceId ? { correctPlaceId, reviews } : { reviews });
}
