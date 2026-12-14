import { GOOGLE_REVIEWS_LISTING_URL, type GooglePlaceReviews, type GooglePlaceReview } from "./place-reviews";

const ratings: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
type ProfileReview = { reviewId?: string; reviewer?: { displayName?: string; profilePhotoUrl?: string; isAnonymous?: boolean }; starRating?: string; comment?: string; createTime?: string };
type ReviewPage = { reviews?: ProfileReview[]; averageRating?: number; totalReviewCount?: number; nextPageToken?: string };

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error("Google Business Profile configuration incomplete");
  return value;
}

async function token() {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: required("GOOGLE_GBP_CLIENT_ID"), client_secret: required("GOOGLE_GBP_CLIENT_SECRET"), refresh_token: required("GOOGLE_GBP_REFRESH_TOKEN") }),
  });
  if (!response.ok) throw new Error("Google OAuth failed");
  const payload = await response.json() as { access_token?: string };
  if (!payload.access_token) throw new Error("Google OAuth token missing");
  return payload.access_token;
}

async function fetchAll(): Promise<GooglePlaceReviews> {
  const account = required("GOOGLE_GBP_ACCOUNT_ID");
  const location = required("GOOGLE_GBP_LOCATION_ID");
  if (!/^\d+$/.test(account) || !/^\d+$/.test(location)) throw new Error("Invalid Google Business Profile IDs");
  const accessToken = await token();
  const reviews = new Map<string, GooglePlaceReview>();
  const seen = new Set<string>();
  let next: string | undefined;
  let count: number | undefined;
  let rating: number | undefined;
  do {
    const url = new URL("https://mybusiness.googleapis.com/v4/accounts/" + account + "/locations/" + location + "/reviews");
    url.searchParams.set("pageSize", "50");
    url.searchParams.set("orderBy", "updateTime desc");
    if (next) url.searchParams.set("pageToken", next);
    const response = await fetch(url, { headers: { Authorization: "Bearer " + accessToken }, cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error("Google Business Profile reviews request failed");
    const page = await response.json() as ReviewPage;
    if (count === undefined) { count = page.totalReviewCount; rating = page.averageRating; }
    for (const review of page.reviews ?? []) {
      const score = ratings[review.starRating ?? ""];
      if (!review.reviewId || !score) throw new Error("Invalid Google Business Profile review");
      const date = review.createTime && Number.isFinite(Date.parse(review.createTime)) ? new Date(review.createTime).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";
      reviews.set(review.reviewId, {
        id: review.reviewId, author: review.reviewer?.isAnonymous ? "Anonymous Google reviewer" : review.reviewer?.displayName || "Google reviewer",
        authorUrl: null, photoUrl: review.reviewer?.isAnonymous ? null : review.reviewer?.profilePhotoUrl ?? null,
        rating: score, text: review.comment ?? "", relativeTime: date, reviewUrl: GOOGLE_REVIEWS_LISTING_URL,
      });
    }
    next = page.nextPageToken || undefined;
    if (next && seen.has(next)) throw new Error("Repeated Google review page token");
    if (next) seen.add(next);
  } while (next);
  if (typeof count !== "number" || count !== reviews.size || (count > 0 && (typeof rating !== "number" || !Number.isFinite(rating) || rating < 1 || rating > 5))) throw new Error("Incomplete Google review history");
  return { name: "Mundoria", listingUrl: GOOGLE_REVIEWS_LISTING_URL, rating: rating ?? 0, reviewCount: count, reviews: Array.from(reviews.values()), source: "business-profile" };
}

// No persistent storage or prefetching of Business Profile review content.
// Only activate after Google confirms the public-display use case and the owner
// verifies that the configured account/location is Mundoria's actual listing.
let inFlight: Promise<GooglePlaceReviews> | null = null;
export async function getAllGoogleReviews(): Promise<GooglePlaceReviews | null> {
  if (process.env.GOOGLE_GBP_PUBLIC_DISPLAY_APPROVED !== "true") return null;
  if (!inFlight) inFlight = fetchAll().finally(() => { inFlight = null; });
  try { return await inFlight; } catch { return null; }
}
