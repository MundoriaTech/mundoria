import { ArrowRight } from "lucide-react";

import { CrmLink } from "@/components/analytics/crm-link";
import { FreeHourQuote } from "@/components/marketing/ads/free-hour-quote";
import { PromoReviewCarousel } from "@/components/marketing/ads/promo-review-carousel";
import { MarketingFaqColumnsSection } from "@/components/marketing/marketing-faq-columns-section";
import { PhotoFeatureBand } from "@/components/marketing/service-category/photo-feature-band";
import { SERVICE_HERO_TITLE_CLASS, ServicePhotoHero } from "@/components/marketing/service-category/service-photo-hero";
import {
  FIRST_VISIT_OFFER_MAX_SESSION_HOURS,
  FIRST_VISIT_OFFER_MIN_HOURS,
  FREE_HOUR_PROMO_CODE,
} from "@/lib/bookings/first-visit-offer";
import type { LandingReview } from "@/lib/marketing/landing-reviews";
import { cn } from "@/lib/utils";

function offerFaqs(fromRate: string) {
  return [
    {
      question: "How does the free hour work?",
      answer: `Book at least ${FIRST_VISIT_OFFER_MIN_HOURS} hours of regular cleaning and we’ll add one extra hour on the visit you choose. This covers cleaning time. The first-visit setup fee is charged separately when it applies.`,
    },
    {
      question: "Who can use this offer?",
      answer: `Use ${FREE_HOUR_PROMO_CODE} once per customer on your first regular clean or your next visit in an area we cover.`,
    },
    {
      question: "How do I claim my free hour?",
      answer: `Enter your address to start a regular cleaning booking, choose a schedule and select ${FIRST_VISIT_OFFER_MIN_HOURS} to ${FIRST_VISIT_OFFER_MAX_SESSION_HOURS} hours. Enter and apply ${FREE_HOUR_PROMO_CODE} at checkout, then check your summary before confirming.`,
    },
    {
      question: "How much will my clean cost?",
      answer: `Regular cleaning starts from ${fromRate}. Your estimate includes the time and options you choose. First-visit setup, products and equipment may cost extra.`,
    },
    {
      question: "How often can I book regular cleaning?",
      answer: "Choose weekly, fortnightly or monthly. The free hour applies to one visit. All other visits are charged as booked.",
    },
    {
      question: "What is included in regular cleaning?",
      answer: "A typical clean includes dusting, hoovering, mopping, kitchen surfaces and bathrooms. Tell us which rooms and priorities matter most when you book.",
    },
    {
      question: "Do I need to provide products and equipment?",
      answer: "Use your own or add supplies when you book. If you add cleaning products or equipment, they're charged for every hour of the visit, including the free one.",
    },
    {
      question: "When do I pay for my cleaning?",
      answer: "We collect payment after your clean. A temporary card hold may appear before the visit.",
    },
    {
      question: "Who will clean my home?",
      answer: "We match you with a trusted, experienced cleaner based on your location, schedule and cleaning needs. All cleaners are DBS checked.",
    },
  ];
}

export function FreeHourPromoPage({ fromRate, reviews, googleRating }: {
  fromRate: string;
  reviews: LandingReview[];
  googleRating?: number;
}) {
  return (
    <>
      <ServicePhotoHero
        allowContentOverflow
        alt=""
        image="/images/marketing/free-hour-christmas-hero.jpg"
        imagePosition="object-[68%_center] sm:object-[65%_center] lg:object-[center_46%]"
        overlay={(
          <>
            <div
              aria-hidden
              className="absolute inset-0 bg-gradient-to-r from-[#3a1a52] via-[#4a2558] via-[66%] to-transparent to-[98%] mix-blend-multiply lg:via-[30%] lg:to-[84%]"
            />
            <div
              aria-hidden
              className="absolute inset-0 bg-gradient-to-r from-[#1c133b]/55 via-[#291845]/45 via-[70%] to-transparent to-[98%] lg:via-[#291845]/25 lg:via-[50%] lg:to-[84%]"
            />
          </>
        )}
      >
        <div className="max-w-xl">
          <p className="mb-2.5 text-[11px] font-bold uppercase tracking-[.075em] text-[#ead8ff] sm:text-xs">
            Offer
          </p>
          <h1 className={cn(SERVICE_HERO_TITLE_CLASS, "text-[#ffdc90]")}>
            Your next hour <span className="block">is on us.</span>
          </h1>
          <div className="mt-3 max-w-md space-y-2 text-pretty text-base font-semibold leading-6 text-white sm:mt-4 sm:text-lg sm:leading-7">
            <p>Book {FIRST_VISIT_OFFER_MIN_HOURS} hours or more and enjoy an extra hour of cleaning, completely free.</p>
            <p>Use it on your first regular clean or your next visit.</p>
          </div>
          <p className="mt-2 text-sm leading-5 text-white/95">From {fromRate}.</p>
          <FreeHourQuote />
        </div>
      </ServicePhotoHero>

      <PhotoFeatureBand pricingFirst />

      <section className="scroll-mt-24 bg-white px-4 py-11 sm:px-8 sm:py-[3.25rem]" id="reviews">
        <div className="mx-auto max-w-6xl">
          <div className="text-center">
            <h2 className="text-balance text-[1.6rem] font-bold leading-tight tracking-[-.035em] text-[#1c133b] sm:text-[2rem]">
              See what people are saying…
            </h2>
            <p className="mt-2.5 text-sm text-[#5a5470] sm:text-base">
              Hear from people who have booked with Mundoria.
            </p>
          </div>
          <PromoReviewCarousel
            googleRating={googleRating}
            previewTrustScore={process.env.VERCEL_ENV === "preview" || process.env.NODE_ENV === "development" ? 4.3 : undefined}
            reviews={reviews}
          />
        </div>
      </section>

      <MarketingFaqColumnsSection
        compact
        footer={
          <div className="flex justify-center">
            <CrmLink className="inline-flex min-h-12 w-full max-w-60 items-center justify-center gap-2 rounded-full bg-[#1c133b] px-6 text-sm font-bold text-white hover:bg-[#382552]"
              crmEvent="booking_cta_click" crmPayload={{ action: "Book a clean", item: "book-2-get-1-free" }}
              href="#get-a-quote">
              Book a clean <ArrowRight aria-hidden className="size-4" />
            </CrmLink>
          </div>
        }
        items={offerFaqs(fromRate)}
        title="Everything you need to know before you book"
        variant="service"
      />
    </>
  );
}
