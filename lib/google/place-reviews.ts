const LISTING_QUERY = "Mundoria Uk 32 High Street Bromsgrove";
/** Opens the Mundoria Google listing, where the full review list is shown. */
export const GOOGLE_REVIEWS_LISTING_URL = "https://g.page/r/CVyDBOZJcK_9EBM";

const LISTING_URL = GOOGLE_REVIEWS_LISTING_URL;

export type GooglePlaceReview = {
  author: string;
  authorUrl: string | null;
  id: string;
  photoUrl: string | null;
  rating: number;
  relativeTime: string;
  reviewUrl?: string | null;
  text: string;
};

export type GooglePlaceReviews = {
  source?: "places" | "business-profile";
  listingUrl: string;
  name: string;
  rating: number;
  reviewCount: number;
  reviews: GooglePlaceReview[];
};

type PlacePayload = {
  displayName?: { text?: string };
  googleMapsUri?: string;
  id?: string;
  rating?: number;
  reviews?: Array<{
    authorAttribution?: {
      displayName?: string;
      photoUri?: string;
      uri?: string;
    };
    name?: string;
    rating?: number;
    relativePublishTimeDescription?: string;
    googleMapsUri?: string;
    text?: { text?: string };
  }>;
  userRatingCount?: number;
};

function apiKey() {
  const key = process.env.GOOGLE_PLACES_API_KEY?.trim();
  return key || null;
}

/**
 * The listing behind GOOGLE_REVIEWS_LISTING_URL (g.page/r/CVyDBOZJcK_9EBM
 * encodes this Maps CID). Google returns it in googleMapsUri as ?cid=…, so a
 * listing is ours when the CID matches, whatever name Google shows for it.
 */
const OUR_CID = "18279952875214111580";

function cidOf(uri: string | undefined) {
  if (!uri) return null;
  try {
    return new URL(uri).searchParams.get("cid");
  } catch {
    return null;
  }
}

function isOurs(place: PlacePayload) {
  if (cidOf(place.googleMapsUri) === OUR_CID) return true;
  return /mundoria/i.test(place.displayName?.text ?? "");
}

function mapPlace(place: PlacePayload, trusted = false): GooglePlaceReviews | null {
  if (!place.rating || !place.userRatingCount) return null;
  // Guard against a mis-set GOOGLE_PLACE_ID pointing at another business.
  if (!trusted && !isOurs(place)) return null;
  const reviews = (place.reviews ?? [])
    .map((review, index) => ({
      author: review.authorAttribution?.displayName?.trim() || "Google user",
      authorUrl: review.authorAttribution?.uri ?? null,
      id: review.name || `${place.id ?? "review"}-${index}`,
      photoUrl: review.authorAttribution?.photoUri ?? null,
      rating: review.rating ?? 0,
      relativeTime: review.relativePublishTimeDescription ?? "",
      reviewUrl: review.googleMapsUri ?? place.googleMapsUri ?? LISTING_URL,
      text: review.text?.text?.trim() ?? "",
    }))
    .filter((review) => review.rating > 0);

  return {
    listingUrl: place.googleMapsUri || LISTING_URL,
    name: place.displayName?.text?.trim() || "Mundoria Uk",
    rating: place.rating,
    reviewCount: place.userRatingCount,
    source: "places",
    reviews,
  };
}

/** Why the listing couldn't be loaded (safe to show: no secrets, no Google text). */
export type GoogleReviewsStatus =
  | "ok"
  | "no_api_key"
  | "place_search_failed"
  | "place_not_found"
  | "no_rating"
  | "error";

/** Public facts about a listing we looked at (for diagnosing GOOGLE_PLACE_ID). */
export type GoogleListingCandidate = {
  cid: string | null;
  id: string;
  isOurListing: boolean;
  name: string | null;
  rating: number | null;
  reviewCount: number | null;
  source: "configured" | "search";
};

const DETAIL_FIELDS = "id,displayName,rating,userRatingCount,googleMapsUri,reviews";

async function placeDetails(id: string, key: string): Promise<PlacePayload | null> {
  const response = await fetch(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(id)}`,
    {
      headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": DETAIL_FIELDS },
      next: { revalidate: 3600 },
    },
  );
  if (!response.ok) return null;
  return (await response.json()) as PlacePayload;
}

async function searchPlaces(key: string, textQuery: string): Promise<PlacePayload[] | null> {
  const response = await fetch("https://places.googleapis.com/v1/places:searchText", {
    body: JSON.stringify({ pageSize: 10, textQuery }),
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask":
        "places.id,places.displayName,places.rating,places.userRatingCount,places.googleMapsUri",
    },
    method: "POST",
    next: { revalidate: 3600 },
  });
  if (!response.ok) return null;
  return ((await response.json()) as { places?: PlacePayload[] }).places ?? [];
}

function candidate(place: PlacePayload, source: GoogleListingCandidate["source"]): GoogleListingCandidate {
  return {
    cid: cidOf(place.googleMapsUri),
    id: place.id ?? "",
    isOurListing: cidOf(place.googleMapsUri) === OUR_CID,
    name: place.displayName?.text ?? null,
    rating: place.rating ?? null,
    reviewCount: place.userRatingCount ?? null,
    source,
  };
}

/**
 * The Place ID for our listing's CID, via the legacy Places API (which accepts
 * ?cid=); the new API has no CID lookup. Null if that API isn't enabled.
 */
async function placeIdForOurCid(key: string): Promise<string | null> {
  const url = new URL("https://maps.googleapis.com/maps/api/place/details/json");
  url.searchParams.set("cid", OUR_CID);
  url.searchParams.set("fields", "place_id");
  url.searchParams.set("key", key);
  const response = await fetch(url, { next: { revalidate: 3600 } });
  if (!response.ok) return null;
  const payload = (await response.json()) as { result?: { place_id?: string } };
  return payload.result?.place_id ?? null;
}

export async function getGooglePlaceReviews(): Promise<GooglePlaceReviews | null> {
  return (await getGooglePlaceReviewsWithStatus()).reviews;
}

/**
 * The Mundoria listing's reviews. Tries GOOGLE_PLACE_ID, then searches Google
 * and picks the listing whose CID matches our review link (or, failing that,
 * one named Mundoria with a rating). Reports the right Place ID when
 * GOOGLE_PLACE_ID is set to something else.
 */
export async function getGooglePlaceReviewsWithStatus(): Promise<{
  candidates?: GoogleListingCandidate[];
  correctPlaceId?: string;
  reviews: GooglePlaceReviews | null;
  status: GoogleReviewsStatus;
}> {
  const key = apiKey();
  if (!key) return { reviews: null, status: "no_api_key" };
  try {
    const configured = process.env.GOOGLE_PLACE_ID?.trim() || null;
    const candidates: GoogleListingCandidate[] = [];
    if (configured) {
      const place = await placeDetails(configured, key);
      if (place) {
        candidates.push(candidate(place, "configured"));
        const reviews = mapPlace(place);
        if (reviews) return { reviews, status: "ok" };
      }
    }

    // Most direct: the listing our review link points at.
    const byCid = await placeIdForOurCid(key).catch(() => null);
    if (byCid && byCid !== configured) {
      const place = await placeDetails(byCid, key);
      if (place) {
        candidates.push({ ...candidate(place, "search"), isOurListing: true });
        // Found by our own CID, so it is our listing whatever its name.
        const reviews = mapPlace(place, true);
        if (reviews) return { correctPlaceId: byCid, reviews, status: "ok" };
      }
    }

    const results = [
      ...((await searchPlaces(key, LISTING_QUERY)) ?? []),
      ...((await searchPlaces(key, "Mundoria cleaning")) ?? []),
    ];
    if (!results.length) {
      return { candidates, reviews: null, status: candidates.length ? "place_not_found" : "place_search_failed" };
    }
    const seen = new Set(candidates.map((item) => item.id));
    for (const place of results) {
      if (place.id && !seen.has(place.id)) {
        seen.add(place.id);
        candidates.push(candidate(place, "search"));
      }
    }
    const pick =
      results.find((place) => cidOf(place.googleMapsUri) === OUR_CID) ??
      results.find((place) => /mundoria/i.test(place.displayName?.text ?? "") && place.userRatingCount);
    if (!pick?.id) return { candidates, reviews: null, status: "place_not_found" };

    const details = await placeDetails(pick.id, key);
    const reviews = details ? mapPlace(details) : null;
    return {
      candidates: reviews ? undefined : candidates,
      correctPlaceId: pick.id !== configured ? pick.id : undefined,
      reviews,
      status: reviews ? "ok" : "no_rating",
    };
  } catch {
    return { reviews: null, status: "error" };
  }
}
