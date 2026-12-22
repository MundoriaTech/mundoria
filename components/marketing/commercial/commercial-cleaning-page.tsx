"use client";

import { LazyImage as Image } from "@/components/shared/lazy-image";
import Link from "next/link";
import { Check } from "lucide-react";

import { BrandedSection } from "@/components/marketing/branded-page-sections";
import {
  FeaturedCleanerCards,
  type FeaturedCleanerCardData,
} from "@/components/marketing/featured-cleaner-cards";
import { HeroReviewsLink } from "@/components/marketing/hero-reviews-link";
import { LANDING_NAV_BLOCK } from "@/components/marketing/landing/nav-metrics";
import { CustomerReviewsSection } from "@/components/marketing/customer-reviews-section";
import { LocationStickyBookBar } from "@/components/marketing/location-sticky-book-bar";
import { CategoryHeroOverlay } from "@/components/marketing/service-category/category-hero-overlay";
import { CategoryServiceCard } from "@/components/marketing/service-category/category-service-card";
import { CategoryServicesCarousel } from "@/components/marketing/service-category/category-services-carousel";
import { PhotoFeatureBand } from "@/components/marketing/service-category/photo-feature-band";
import type { LandingReview } from "@/lib/marketing/landing-reviews";

const HERO_IMAGE = "/images/marketing/landing/commercial-hero.jpg";

const SERVICE_CARDS = [
  {
    href: "/workspace-cleaning/office",
    image: "/images/marketing/landing/commercial-office.png",
    label: "Office Cleaning",
    objectPosition: "object-center",
  },
  {
    href: "/workspace-cleaning/retail-and-hospitality",
    image: "/images/marketing/landing/commercial-retail.png",
    label: "Retail & Hospitality Cleaning",
    objectPosition: "object-center",
  },
  {
    href: "/workspace-cleaning/education",
    image: "/images/marketing/landing/commercial-education.png",
    label: "Educational Facility Cleaning",
    objectPosition: "object-center",
  },
  {
    href: "/workspace-cleaning/communal-areas",
    image: "/images/marketing/landing/commercial-communal.png",
    label: "Communal Area Cleaning",
    objectPosition: "object-center",
  },
] as const;

export function CommercialCleaningPage({
  bookingHref,
  cleaners = [],
  place = "Birmingham",
  reviews = [],
}: {
  bookingHref: string;
  cleaners?: FeaturedCleanerCardData[];
  place?: string;
  reviews?: LandingReview[];
}) {
  return (
    <>
      <section
        className="relative isolate overflow-hidden"
        style={{ marginTop: `calc(-1 * ${LANDING_NAV_BLOCK})` }}
      >
        <div className="absolute inset-0">
          <Image
            alt=""
            aria-hidden
            className="object-cover object-[center_28%]"
            fill
            priority
            sizes="100vw"
            src={HERO_IMAGE}
          />
          <CategoryHeroOverlay />
        </div>

        <div
          className="relative mx-auto flex min-h-[22rem] w-full max-w-[1400px] flex-col justify-end px-4 pb-8 sm:min-h-[26rem] sm:px-8 sm:pb-10 lg:min-h-[28rem] lg:px-12 lg:pb-12"
          style={{ paddingTop: `calc(${LANDING_NAV_BLOCK} + 2rem)` }}
        >
          <div className="relative">
            <HeroReviewsLink tone="light" />

            <div className="max-w-xl pb-2 sm:pb-4 sm:pr-44">
              <h1 className="text-balance text-[2rem] font-semibold leading-[1.05] tracking-[-0.04em] text-white min-[400px]:text-[2.35rem] sm:text-5xl lg:text-[3.25rem]">
                Workspace Cleaning
              </h1>
              <p className="mt-3 max-w-md text-pretty text-[14px] font-normal leading-6 text-white/95 sm:mt-4 sm:text-base sm:leading-7">
                Offices, retail, education and communal spaces, cleaned without
                the chase
              </p>
              <ul className="mt-5 space-y-2.5 text-[13px] font-medium text-white sm:mt-6 sm:text-sm">
                {[
                  "One-off or recurring workplace cleans",
                  "Clear estimates before you book",
                  "Reliable, vetted cleaners you can trust",
                ].map((item) => (
                  <li className="flex items-start gap-2.5" key={item}>
                    <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-white/20">
                      <Check className="h-3 w-3" strokeWidth={3} />
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <Link
                className="mt-6 hidden h-11 items-center justify-center rounded-full bg-white px-6 text-sm font-semibold text-[#1c133b] transition hover:bg-white/90 md:inline-flex sm:mt-8"
                href={bookingHref}
              >
                Book workspace cleaning
              </Link>
            </div>
          </div>
        </div>
      </section>

      <PhotoFeatureBand />

      <section className="px-4 py-10 sm:px-8 sm:py-14">
        <div className="mx-auto max-w-6xl">
          <CategoryServicesCarousel
            label="services"
            title={
              <h2 className="max-w-lg text-[1.35rem] font-semibold leading-tight tracking-[-0.03em] text-[#1c133b] sm:text-2xl lg:text-[1.75rem]">
                Choose your workspace cleaning service
              </h2>
            }
          >
            {SERVICE_CARDS.map((service) => (
              <CategoryServiceCard
                bookingHref={bookingHref}
                href={service.href}
                image={service.image}
                key={service.label}
                label={service.label}
                objectPosition={service.objectPosition}
                sizes="(min-width: 1280px) 25vw, (min-width: 1024px) 260px, 240px"
              />
            ))}
          </CategoryServicesCarousel>
        </div>
      </section>

      <CustomerReviewsSection
        heading={`Cleaning reviews in ${place}`}
        reviews={reviews}
      />

      {cleaners.length ? (
        <BrandedSection tone="cream">
          <h2 className="max-w-lg text-[1.35rem] font-semibold leading-tight tracking-[-0.03em] text-[#1c133b] sm:text-2xl lg:text-[1.75rem]">
            Your next cleaner could be right here.
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#5a5470]">
            Find a vetted cleaner in Birmingham, with ratings from completed
            visits.
          </p>
          <FeaturedCleanerCards bookingHref={bookingHref} cleaners={cleaners} />
        </BrandedSection>
      ) : null}

      <LocationStickyBookBar bookingHref={bookingHref} />
    </>
  );
}
