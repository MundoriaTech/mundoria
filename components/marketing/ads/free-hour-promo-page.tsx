import { ArrowRight, Star } from "lucide-react";

import { CrmLink } from "@/components/analytics/crm-link";
import { FreeHourQuote } from "@/components/marketing/ads/free-hour-quote";
import { PromoReviewCarousel } from "@/components/marketing/ads/promo-review-carousel";
import { GoogleMark } from "@/components/marketing/google-reviews-drawer";
import { MarketingFaqColumnsSection } from "@/components/marketing/marketing-faq-columns-section";
import { PhotoFeatureBand } from "@/components/marketing/service-category/photo-feature-band";
import { SERVICE_HERO_TITLE_CLASS, ServicePhotoHero } from "@/components/marketing/service-category/service-photo-hero";
import {
  FIRST_VISIT_OFFER_MAX_SESSION_HOURS,
  FIRST_VISIT_OFFER_MIN_HOURS,
  FREE_HOUR_PROMO_CODE,
} from "@/lib/bookings/first-visit-offer";
import type { LandingReview } from "@/lib/marketing/landing-reviews";

const GOOGLE_REVIEWS = "https://www.google.com/maps/place/Mundoria/@52.4908601,-2.0131076,17z/data=!4m8!3m7!1s0x48709706e769fe5d:0x5825970dacb515af!8m2!3d52.4908602!4d-2.0082367!9m1!1b1!16s%2Fg%2F11p2k70ys0";
const TRUSTPILOT_REVIEWS = "https://www.trustpilot.com/review/mundoria.co.uk#reviews:~:text=All%20reviews";

const reviewsLinks = [
  { href: GOOGLE_REVIEWS, label: "Google reviews", icon: <GoogleMark className="size-4 shrink-0 sm:size-[1.125rem]" /> },
  { href: TRUSTPILOT_REVIEWS, label: "Trustpilot reviews", icon: <Star aria-hidden className="size-4 shrink-0 fill-[#00a87e] text-[#00a87e] sm:size-[1.125rem]" strokeWidth={0} /> },
];

function offerFaqs(fromRate: string) {
  return [
    {
      question: "How does the free hour work?",
      answer: `Book at least ${FIRST_VISIT_OFFER_MIN_HOURS} hours of regular cleaning and we’ll add one extra hour on your first eligible visit. This covers cleaning time. The first-visit setup fee is charged separately when it applies.`,
    },
    {
      question: "Who can use this offer?",
      answer: `New customers can use ${FREE_HOUR_PROMO_CODE} once, on their first eligible regular cleaning booking in a service area we cover.`,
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
      answer: "Choose weekly, fortnightly, monthly or custom dates. The free hour applies to the first eligible visit. Later visits are charged as booked.",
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

export function FreeHourPromoPage({ fromRate, reviews }: { fromRate: string; reviews: LandingReview[] }) {
  return (
    <>
      <ServicePhotoHero
        allowContentOverflow
        alt=""
        image="/images/marketing/free-hour-christmas-hero.jpg"
        imagePosition="object-[68%_center] sm:object-[65%_center] lg:object-[center_46%]"
        mobileOverlay
      >
        <div className="max-w-xl">
          <p className="mb-2.5 text-[11px] font-bold uppercase tracking-[.075em] text-[#ead8ff] sm:text-xs">
            Limited offer
          </p>
          <h1 className={SERVICE_HERO_TITLE_CLASS}>
            Book 2 hours. <span className="block text-[#ffdc90]">Get 1 hour free.</span>
          </h1>
          <div className="mt-3 max-w-md text-pretty text-sm leading-6 text-white/95 sm:mt-4 sm:text-base">
            <p className="font-semibold text-white">Reliable, vetted cleaners you can trust</p>
            <p>On your first regular clean.</p>
          </div>
          <FreeHourQuote />
          <p className="mt-2.5 text-xs leading-5 text-white/95 sm:text-[13px]">
            From {fromRate}. First visit only. Setup and selected supplies charged separately.
          </p>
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
            <nav aria-label="Review sites" className="mx-auto mt-5 grid max-w-[35.5rem] grid-cols-2 divide-x divide-[#e4e1ea] overflow-hidden rounded-[.9rem] border border-[#e4e1ea]">
              {reviewsLinks.map(({ href, icon, label }) => (
                <a className="inline-flex min-h-12 items-center justify-center gap-1.5 px-2 text-xs font-bold text-[#1c133b] transition hover:bg-[#f5f0fb] hover:text-[#6a45b8] focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-[#6a45b8] sm:text-sm"
                  href={href} key={label} rel="noopener noreferrer" target="_blank">
                  {icon}
                  <span>{label}</span>
                  <ArrowRight aria-hidden className="hidden size-3.5 shrink-0 min-[360px]:block" />
                </a>
              ))}
            </nav>
          </div>
          <PromoReviewCarousel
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
