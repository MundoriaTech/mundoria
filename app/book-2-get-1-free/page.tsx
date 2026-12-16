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
    "Book 2 hours of regular house cleaning and get 1 hour free on your first visit. Get a quote and use MUN1H at checkout.",
  noIndex: true,
  path: "/book-2-get-1-free",
  title: "Book 2 Hours, Get 1 Free | Mundoria",
});

export default async function Book2Get1FreeRoute() {
  const [pricing, reviews] = await Promise.all([
    loadServicePricing(),
    loadDirectoryReviews({ serviceType: "regular", limit: 8 }),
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
        reviews={directoryReviewsToLandingReviews(publishedReviews(reviews, 8))}
      />
    </MarketingShell>
  );
}
