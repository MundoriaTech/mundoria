import { unstable_cache } from "next/cache";

export type TrustpilotReviews = {
  refreshedAt: number;
  trustScore: number;
  reviewCount: number;
  reviews: Array<{ id: string; name: string; title: string; text: string; rating: number; createdAt: string; url: string }>;
};

type Business = { id?: string; name?: { identifying?: string }; score?: { trustScore?: number }; numberOfReviews?: { total?: number } };
type PublicReview = { id?: string; title?: string; text?: string; stars?: number; createdAt?: string; consumer?: { displayName?: string }; status?: string; reportData?: { reviewVisibility?: string } };
const BASE = "https://api.trustpilot.com/v1/business-units";
const DOMAIN = "mundoria.co.uk";
const DAY = 24 * 60 * 60 * 1000;

async function getJson<T>(path: string, key: string): Promise<T> {
  const response = await fetch(path, { headers: { apikey: key }, cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("Trustpilot request failed");
  return response.json() as Promise<T>;
}

const load = unstable_cache(async (id: string): Promise<TrustpilotReviews> => {
  const key = process.env.TRUSTPILOT_API_KEY?.trim();
  if (!key) throw new Error("Trustpilot not configured");
  const base = BASE + "/" + encodeURIComponent(id);
  const [business, payload] = await Promise.all([
    getJson<Business>(base, key),
    getJson<{ reviews?: PublicReview[] }>(base + "/reviews?page=1&perPage=12&orderBy=createdat.desc&includeReportedReviews=false", key),
  ]);
  if (business.id !== id || business.name?.identifying?.toLowerCase().replace(/^www\./, "") !== DOMAIN) throw new Error("Unexpected Trustpilot business");
  const trustScore = business.score?.trustScore;
  const reviewCount = business.numberOfReviews?.total;
  if (typeof trustScore !== "number" || !Number.isFinite(trustScore) || trustScore < 0 || trustScore > 5 || typeof reviewCount !== "number" || !Number.isInteger(reviewCount) || reviewCount < 0 || !Array.isArray(payload.reviews)) throw new Error("Invalid Trustpilot response");
  const reviews = payload.reviews.flatMap((review) => {
    if (!review.id || !/^[a-f0-9]{24}$/i.test(review.id) || !review.consumer?.displayName || typeof review.text !== "string" || typeof review.title !== "string" || typeof review.stars !== "number" || !Number.isInteger(review.stars) || review.stars < 1 || review.stars > 5 || !review.createdAt || !Number.isFinite(Date.parse(review.createdAt)) || review.reportData?.reviewVisibility === "hidden" || (review.status && review.status.toLowerCase() !== "active")) return [];
    return [{ id: review.id, name: review.consumer.displayName, title: review.title, text: review.text, rating: review.stars, createdAt: review.createdAt, url: "https://www.trustpilot.com/reviews/" + review.id }];
  });
  return { refreshedAt: Date.now(), trustScore, reviewCount, reviews };
}, ["mundoria-trustpilot-public-reviews-v1"], { revalidate: 3600 });

export async function getTrustpilotReviews(): Promise<TrustpilotReviews | null> {
  // Enable only after confirming the subscription permits a custom API display.
  const id = process.env.TRUSTPILOT_BUSINESS_UNIT_ID?.trim();
  if (process.env.TRUSTPILOT_CUSTOM_DISPLAY_ENABLED !== "true" || !process.env.TRUSTPILOT_API_KEY?.trim() || !id || !/^[a-f0-9]{24}$/i.test(id)) return null;
  try {
    const result = await load(id);
    return Date.now() - result.refreshedAt < DAY ? result : null;
  } catch { return null; }
}
