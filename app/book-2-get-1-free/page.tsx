import type { Metadata } from "next";

import { FreeHourLanding } from "@/components/marketing/ads/free-hour-landing";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { loadServicePricing } from "@/lib/customer/pricing-config";
import { houseCleaningFromLabel } from "@/lib/customer/published-pricing";
import { loadPageDirectoryContent } from "@/lib/marketing/page-directory";
import { buildPageMetadata } from "@/lib/seo/site";

/** Rebuilt every 5 minutes so the rate card and booking reviews stay current. */
export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const from = houseCleaningFromLabel(await loadServicePricing());
  return buildPageMetadata({
    description: `Book 2 hours of regular house cleaning from ${from} and get 1 hour free on your first visit. Get the offer and use the code at checkout.`,
    noIndex: true,
    path: "/book-2-get-1-free",
    title: "Book 2 Hours, Get 1 Free | Mundoria",
  });
}

export default async function Book2Get1FreeRoute() {
  const [pricing, { reviews }] = await Promise.all([
    loadServicePricing(),
    loadPageDirectoryContent({ category: "residential", cleanerLimit: 1, reviewLimit: 24 }),
  ]);

  return (
    <MarketingShell>
      <FreeHourLanding fromLabel={houseCleaningFromLabel(pricing)} reviews={reviews} />
    </MarketingShell>
  );
}
