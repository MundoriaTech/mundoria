import type { Metadata } from "next";
import { FreeHourPromoPage } from "@/components/marketing/ads/free-hour-promo-page";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { LazyImage } from "@/components/shared/lazy-image";
import { loadServicePricing } from "@/lib/customer/pricing-config";
import { houseCleaningFromLabel } from "@/lib/customer/published-pricing";
import { directoryReviewsToLandingReviews } from "@/lib/marketing/location-review-display";
import { loadDirectoryReviews, publishedReviews } from "@/lib/seo/birmingham-directory";
import { buildPageMetadata } from "@/lib/seo/site";

export const metadata: Metadata = buildPageMetadata({
  description:
    "Book 2 hours or more and get an extra hour of regular cleaning free. Get a quote and use MUN1H at checkout.",
  noIndex: true,
  path: "/book-2-get-1-free",
  title: "Your Next Hour Is on Us | Mundoria",
});

// Preview deployments can use our public aggregate without sharing the production Places key.
async function previewGoogleRating() {
  if (process.env.VERCEL_ENV !== "preview" || process.env.GOOGLE_PLACES_API_KEY) return;
  try {
    const response = await fetch("https://www.mundoria.co.uk/api/google-reviews", {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return;
    const { reviews } = await response.json();
    if (reviews && Number.isFinite(reviews.rating) && reviews.rating > 0 && reviews.rating <= 5 &&
        Number.isInteger(reviews.reviewCount) && reviews.reviewCount > 0) {
      return { rating: Number(reviews.rating), reviewCount: Number(reviews.reviewCount) };
    }
  } catch {
    // The link to the Google listing remains available if the feed is down.
  }
}

export default async function Book2Get1FreeRoute() {
  const [pricing, reviews, googleRating] = await Promise.all([
    loadServicePricing(),
    loadDirectoryReviews({ serviceType: "regular", limit: 8 }),
    previewGoogleRating(),
  ]);
  return (
    <MarketingShell
      className="overflow-x-clip"
      navbarDecoration={(
        <LazyImage
          alt=""
          className="pointer-events-none absolute -right-4 bottom-[calc(100%-1.25rem)] z-10 size-[4.5rem] rotate-[15deg] -scale-x-100 object-contain drop-shadow-[0_4px_3px_#33151b50] sm:-right-7 sm:bottom-[calc(100%-1.5rem)] sm:size-[5.5rem]"
          height={192}
          priority
          src="/images/marketing/free-hour-christmas-hat.png"
          unoptimized
          width={192}
        />
      )}
      quoteHref="#get-a-quote"
    >
      <FreeHourPromoPage
        fromRate={houseCleaningFromLabel(pricing)}
        googleRating={googleRating}
        reviews={directoryReviewsToLandingReviews(publishedReviews(reviews, 8))}
      />
    </MarketingShell>
  );
}
