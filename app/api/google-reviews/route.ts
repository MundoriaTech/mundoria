import { NextResponse } from "next/server";

import { getGooglePlaceReviewsWithStatus } from "@/lib/google/place-reviews";

/**
 * Refresh hourly. Without this the route is frozen at build time, so a deploy
 * built before GOOGLE_PLACES_API_KEY was set would serve no reviews forever.
 */
export const revalidate = 3600;

export async function GET() {
  const { http, reviews, status } = await getGooglePlaceReviewsWithStatus();
  if (!reviews) {
    // A coarse reason code (no keys or Google messages) so a missing listing
    // can be diagnosed from the live site.
    return NextResponse.json({ http, reviews: null, status });
  }
  return NextResponse.json({ reviews });
}
