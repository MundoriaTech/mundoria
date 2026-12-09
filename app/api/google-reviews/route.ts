import { NextResponse } from "next/server";

import { getGooglePlaceReviewsWithStatus } from "@/lib/google/place-reviews";

/**
 * Refresh hourly. Without this the route is frozen at build time, so a deploy
 * built before GOOGLE_PLACES_API_KEY was set would serve no reviews forever.
 */
export const revalidate = 3600;

export async function GET() {
  const { candidates, correctPlaceId, reviews, status } = await getGooglePlaceReviewsWithStatus();
  // Place IDs and listing names/ratings are public. They're returned only when
  // something needs fixing (no reviews, or GOOGLE_PLACE_ID set to another place).
  if (!reviews) {
    return NextResponse.json({ candidates, reviews: null, status });
  }
  return NextResponse.json(correctPlaceId ? { correctPlaceId, reviews } : { reviews });
}
