import { NextResponse } from "next/server";

import { getAllGoogleReviews } from "@/lib/google/business-profile-reviews";
import { getGooglePlaceReviewsWithStatus } from "@/lib/google/place-reviews";

/**
 * Refresh hourly. Without this the route is frozen at build time, so a deploy
 * built before GOOGLE_PLACES_API_KEY was set would serve no reviews forever.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const all = await getAllGoogleReviews();
  if (all) return NextResponse.json({ reviews: all }, { headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, noarchive" } });
  const { candidates, correctPlaceId, reviews, status } = await getGooglePlaceReviewsWithStatus();
  // Place IDs and listing names/ratings are public. They're returned only when
  // something needs fixing (no reviews, or GOOGLE_PLACE_ID set to another place).
  if (!reviews) {
    return NextResponse.json({ candidates, reviews: null, status });
  }
  return NextResponse.json(correctPlaceId ? { correctPlaceId, reviews } : { reviews });
}
