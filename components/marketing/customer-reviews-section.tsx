import { PromoReviewCarousel } from "@/components/marketing/ads/promo-review-carousel";
import type { LandingReview } from "@/lib/marketing/landing-reviews";

export function CustomerReviewsSection({
  googleRating,
  heading,
  reviews,
}: {
  googleRating?: number;
  heading?: string;
  reviews: LandingReview[];
}) {
  // Only use a local headline when the page actually has local reviews.
  const localHeading = reviews.length ? heading : undefined;
  return (
    <section className="scroll-mt-24 bg-white px-4 py-11 sm:px-8 sm:py-[3.25rem]" id="reviews">
      <div className="mx-auto max-w-6xl">
        <div className="text-center">
          <h2 className="text-balance text-[1.6rem] font-bold leading-tight tracking-[-.035em] text-[#1c133b] sm:text-[2rem]">
            {localHeading ?? "See what people are saying…"}
          </h2>
          <p className="mt-2.5 text-sm text-[#5a5470] sm:text-base">
            {localHeading
              ? "Hear from customers here and across Mundoria."
              : "Hear from people who have booked with Mundoria."}
          </p>
        </div>
        <PromoReviewCarousel
          googleRating={googleRating}
          reviews={reviews}
        />
      </div>
    </section>
  );
}
