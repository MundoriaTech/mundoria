import type { Metadata } from "next";
import { Suspense } from "react";

import { Book2Get1FreePage } from "@/components/marketing/ads/book-2-get-1-free-page";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { buildPageMetadata } from "@/lib/seo/site";

export const metadata: Metadata = buildPageMetadata({
  description:
    "Book 2 hours of regular house cleaning from £17.50 an hour and get 1 hour free on your first visit. Three hours for £35, or request a callback.",
  image: "/images/brand/mundoria-share.png",
  noIndex: true,
  path: "/book-2-get-1-free",
  title: "Book 2 Hours, Get 1 Free | Mundoria",
});

export default function Book2Get1FreeRoute() {
  return (
    <MarketingShell>
      <Suspense fallback={null}>
        <Book2Get1FreePage />
      </Suspense>
    </MarketingShell>
  );
}
