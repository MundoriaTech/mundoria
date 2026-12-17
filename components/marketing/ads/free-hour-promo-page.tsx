import { ArrowRight } from "lucide-react";

import { CrmLink } from "@/components/analytics/crm-link";
import { FreeHourQuote } from "@/components/marketing/ads/free-hour-quote";
import { PromoReviewCarousel } from "@/components/marketing/ads/promo-review-carousel";
import { MarketingFaqColumnsSection } from "@/components/marketing/marketing-faq-columns-section";
import { PhotoFeatureBand } from "@/components/marketing/service-category/photo-feature-band";
import { SERVICE_HERO_TITLE_CLASS, ServicePhotoHero } from "@/components/marketing/service-category/service-photo-hero";
import {
  FIRST_VISIT_OFFER_MIN_HOURS,
  FREE_HOUR_PROMO_CODE,
} from "@/lib/bookings/first-visit-offer";
import type { LandingReview } from "@/lib/marketing/landing-reviews";
import { cn } from "@/lib/utils";

const offerFaqs = [
  {
    question: "How does the free hour offer work?",
    answer: "Book your first regular clean for two hours or more and we'll give you one hour of cleaning on us. Use it on your first clean, put it towards extra cleaning time during your appointment, or save it for your next visit.",
  },
  {
    question: "If I book two hours, do I only pay for one?",
    answer: "Not on your first clean. You'll pay for your two-hour booking and receive an extra hour of cleaning free, which you can use during that appointment or on your next visit.",
  },
  {
    question: "What if I book three or more hours?",
    answer: "We'll automatically take one hour off your cleaning bill. For example, book three hours and pay for two, or book four hours and pay for three.",
  },
  {
    question: "What if I only need two hours of cleaning?",
    answer: "No problem. There's no need to book more time than you need. We'll save your complimentary hour for your next regular clean.",
  },
  {
    question: "Can I use my free hour to extend my cleaning appointment?",
    answer: "Absolutely. If you need a little more time, you can request an extension in 15-minute increments, subject to your cleaner's availability. Your available complimentary time will be applied automatically.",
  },
  {
    question: "What happens if I only use part of my free hour?",
    answer: "You won't lose the rest. If you use 30 minutes on your first clean, we'll save the remaining 30 minutes for your next regular cleaning appointment.",
  },
  {
    question: "How do I claim the offer?",
    answer: (
      <>
        Simply choose regular cleaning, select how many hours you need and enter{" "}
        <strong>{FREE_HOUR_PROMO_CODE}</strong> at checkout. We&apos;ll take care of the rest.
      </>
    ),
  },
  {
    question: "Who can use this offer?",
    answer: "The offer is available to customers making their first regular cleaning booking with Mundoria and can be claimed once per customer.",
  },
  {
    question: "Can I use this offer on other cleaning services?",
    answer: "This one's exclusively for regular cleaning. It doesn't apply to one-off, deep cleaning, end-of-tenancy or other cleaning services.",
  },
  {
    question: "Does the free hour include cleaning products and equipment?",
    answer: "The offer covers cleaning time. Any applicable charges for products and equipment remain unchanged.",
  },
  {
    question: "Will my regular cleaning price change after using the offer?",
    answer: "Your subsequent cleaning appointments will continue at their normal applicable rate once you've used your complimentary hour.",
  },
  {
    question: "Are Mundoria cleaners vetted?",
    answer: "Yes. Our cleaners go through a vetting process before joining Mundoria, so you can spend less time worrying about your space and more time enjoying it.",
  },
  {
    question: "What happens if I need to reschedule my clean?",
    answer: "Life happens. If you reschedule your appointment before using your complimentary hour, your available credit will move with your booking.",
  },
];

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
            preview={process.env.VERCEL_ENV === "preview" || process.env.NODE_ENV === "development"}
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
        items={offerFaqs}
        title="Frequently asked questions"
        variant="service"
      />
    </>
  );
}
