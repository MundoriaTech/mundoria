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
  text: string;
};

export type GooglePlaceReviews = {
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
    text?: { text?: string };
  }>;
  userRatingCount?: number;
};

function apiKey() {
  const key = process.env.GOOGLE_PLACES_API_KEY?.trim();
  return key || null;
}

function mapPlace(place: PlacePayload): GooglePlaceReviews | null {
  if (!place.rating || !place.userRatingCount) return null;
  // Guard against a mis-set GOOGLE_PLACE_ID pointing at another business.
  if (place.displayName?.text && !/mundoria/i.test(place.displayName.text)) {
    return null;
  }
  const reviews = (place.reviews ?? [])
    .map((review, index) => ({
      author: review.authorAttribution?.displayName?.trim() || "Google user",
      authorUrl: review.authorAttribution?.uri ?? null,
      id: review.name || `${place.id ?? "review"}-${index}`,
      photoUrl: review.authorAttribution?.photoUri ?? null,
      rating: review.rating ?? 0,
      relativeTime: review.relativePublishTimeDescription ?? "",
      text: review.text?.text?.trim() ?? "",
    }))
    .filter((review) => review.rating > 0);

  return {
    listingUrl: place.googleMapsUri || LISTING_URL,
    name: place.displayName?.text?.trim() || "Mundoria Uk",
    rating: place.rating,
    reviewCount: place.userRatingCount,
    reviews,
  };
}

/** Why the listing couldn't be loaded (safe to show: no secrets, no Google text). */
export type GoogleReviewsStatus =
  | "ok"
  | "no_api_key"
  | "place_search_failed"
  | "place_not_found"
  | "details_failed"
  | "not_mundoria"
  | "no_rating"
  | "error";

let lastStatus: GoogleReviewsStatus = "ok";
let lastHttp: number | null = null;
/** Public name of a listing that isn't ours (to spot a mis-set GOOGLE_PLACE_ID). */
let lastWrongName: string | null = null;

async function placeDetails(id: string, key: string) {
  const response = await fetch(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(id)}`,
    {
      headers: {
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask":
          "id,displayName,rating,userRatingCount,googleMapsUri,reviews",
      },
      next: { revalidate: 3600 },
    },
  );
  if (!response.ok) {
    lastStatus = "details_failed";
    lastHttp = response.status;
    return null;
  }
  const place = (await response.json()) as PlacePayload;
  const mapped = mapPlace(place);
  if (!mapped) {
    const wrong = Boolean(place.displayName?.text && !/mundoria/i.test(place.displayName.text));
    lastStatus = wrong ? "not_mundoria" : "no_rating";
    if (wrong) lastWrongName = place.displayName?.text ?? null;
  }
  return mapped;
}

async function searchMundoriaPlaceId(key: string) {
  const response = await fetch(
    "https://places.googleapis.com/v1/places:searchText",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "places.id,places.displayName",
      },
      body: JSON.stringify({
        pageSize: 5,
        textQuery: LISTING_QUERY,
      }),
      next: { revalidate: 3600 },
    },
  );
  if (!response.ok) {
    lastStatus = "place_search_failed";
    lastHttp = response.status;
    return null;
  }
  const payload = (await response.json()) as {
    places?: Array<{ displayName?: { text?: string }; id?: string }>;
  };
  // Never fall back to the first search result: that can be a different
  // business, whose rating and review count would then be shown as ours.
  const match = payload.places?.find((place) =>
    /mundoria/i.test(place.displayName?.text ?? ""),
  );
  if (!match?.id) lastStatus = "place_not_found";
  return match?.id ?? null;
}

export async function getGooglePlaceReviews(): Promise<GooglePlaceReviews | null> {
  return (await getGooglePlaceReviewsWithStatus()).reviews;
}

/** Listing plus a coarse reason code when it couldn't be loaded. */
export async function getGooglePlaceReviewsWithStatus(): Promise<{
  /** The Mundoria listing's Place ID, when GOOGLE_PLACE_ID is set to something else. */
  correctPlaceId?: string;
  http: number | null;
  listingName?: string | null;
  reviews: GooglePlaceReviews | null;
  status: GoogleReviewsStatus;
}> {
  lastStatus = "ok";
  lastHttp = null;
  lastWrongName = null;
  const key = apiKey();
  if (!key) return { http: null, reviews: null, status: "no_api_key" };
  try {
    const configured = process.env.GOOGLE_PLACE_ID?.trim() || null;
    if (configured) {
      const reviews = await placeDetails(configured, key);
      if (reviews) return { http: null, reviews, status: "ok" };
    }
    // No ID set, or the set ID isn't the Mundoria listing (it pointed at
    // "8 Mill Ln"): find the listing by name, and report its ID so
    // GOOGLE_PLACE_ID can be corrected.
    const wrongName = lastWrongName;
    const found = await searchMundoriaPlaceId(key);
    const reviews = found ? await placeDetails(found, key) : null;
    return {
      correctPlaceId: configured && found && found !== configured ? found : undefined,
      http: lastHttp,
      listingName: wrongName,
      reviews,
      status: reviews ? "ok" : lastStatus,
    };
  } catch {
    return { http: null, reviews: null, status: "error" };
  }
}
