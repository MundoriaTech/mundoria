export type LandingReview = {
  detail: string;
  id: string;
  name: string;
  quote: string;
  /** Star score (1 to 5) from the customer's own rating, when known. */
  rating?: number | null;
  /** Where the review came from; Google reviews keep the author's link and photo. */
  source?: "customer" | "mundoria" | "google" | "trustpilot";
  title?: string;
  reviewUrl?: string | null;
  authorUrl?: string | null;
  photoUrl?: string | null;
};
