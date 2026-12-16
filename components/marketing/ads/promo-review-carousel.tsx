"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { FeaturedReview, useLandingReviewSources } from "@/components/marketing/landing/reviews-section";
import { freeHourReviews } from "@/lib/marketing/free-hour-reviews";
import type { LandingReview } from "@/lib/marketing/landing-reviews";

const ROTATION_DELAY_MS = 4500;
const ARROW_CLASS = "absolute top-0 z-10 inline-flex size-11 items-center justify-center rounded-full border border-[#e4d9ef] bg-white text-[#524096] shadow-[0_3px_10px_#25183714] transition hover:border-[#bba4db] hover:bg-[#f5f0fb] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6a45b8] sm:top-1/2 sm:-translate-y-1/2";

export function PromoReviewCarousel({
  reviews: ownReviews,
}: {
  reviews: LandingReview[];
}) {
  const { reviews: publishedReviews } = useLandingReviewSources(ownReviews);
  // Keep the supplied reviews in order and alternate with the existing feeds.
  const reviews: LandingReview[] = [];
  for (let i = 0; i < Math.max(freeHourReviews.length, publishedReviews.length); i += 1) {
    if (freeHourReviews[i]) reviews.push(freeHourReviews[i]);
    if (publishedReviews[i]) reviews.push(publishedReviews[i]);
  }
  const track = useRef<HTMLDivElement>(null);
  const trackId = useId();
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(false);
  const [linkFocused, setLinkFocused] = useState(false);
  const [touching, setTouching] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(true);
  const count = reviews.length;
  const canRotate = count > 1;

  useEffect(() => {
    if (!canRotate || !track.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      threshold: 0.25,
    });
    observer.observe(track.current);
    return () => observer.disconnect();
  }, [canRotate]);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    function updateMotionPreference() {
      setReducedMotion(query.matches);
    }
    updateMotionPreference();
    query.addEventListener("change", updateMotionPreference);
    return () => query.removeEventListener("change", updateMotionPreference);
  }, []);

  useEffect(() => {
    if (!canRotate || !visible || linkFocused || touching) return;
    const timeout = window.setTimeout(() => {
      const element = track.current;
      if (element) {
        element.scrollTo({
          left: (index + 1) * element.clientWidth,
          behavior: reducedMotion ? "instant" : "smooth",
        });
      }
    }, ROTATION_DELAY_MS);
    return () => window.clearTimeout(timeout);
  }, [canRotate, index, linkFocused, reducedMotion, touching, visible]);

  if (!count) return null;

  function move(direction: number) {
    const element = track.current;
    if (!element?.clientWidth) return;
    const current = Math.min(count - 1, Math.round(element.scrollLeft / element.clientWidth));
    const wrapBack = direction < 0 && current === 0;
    const next = wrapBack ? count - 1 : current + direction;
    element.scrollTo({
      left: next * element.clientWidth,
      behavior: reducedMotion || wrapBack ? "instant" : "smooth",
    });
  }

  return (
    <div
      aria-label="Customer reviews"
      aria-roledescription={canRotate ? "carousel" : undefined}
      className={canRotate ? "relative mx-auto mt-8 max-w-[62rem] sm:mt-10 sm:px-14" : "mx-auto mt-8 max-w-[55rem] sm:mt-10"}
      role="group"
    >
      {canRotate ? (
        <>
          <button
            aria-controls={trackId}
            aria-label="Previous review"
            className={`${ARROW_CLASS} right-[3.25rem] sm:left-0 sm:right-auto`}
            onClick={() => move(-1)}
            type="button"
          >
            <ChevronLeft aria-hidden className="size-5" />
          </button>
          <button
            aria-controls={trackId}
            aria-label="Next review"
            className={`${ARROW_CLASS} right-0`}
            onClick={() => move(1)}
            type="button"
          >
            <ChevronRight aria-hidden className="size-5" />
          </button>
        </>
      ) : null}
      <div
        aria-label={canRotate ? "Swipe or use the arrow keys to browse reviews" : undefined}
        className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        id={trackId}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setLinkFocused(false);
        }}
        onFocus={(event) => setLinkFocused(event.target !== event.currentTarget)}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
          event.preventDefault();
          move(event.key === "ArrowLeft" ? -1 : 1);
        }}
        onTouchCancel={() => setTouching(false)}
        onTouchEnd={() => setTouching(false)}
        onTouchStart={() => setTouching(true)}
        onScroll={({ currentTarget }) => {
          const { clientWidth, scrollLeft } = currentTarget;
          if (!clientWidth) return;
          // The repeated first slide lets the last slide transition forward.
          if (canRotate && scrollLeft >= count * clientWidth - 1) {
            currentTarget.scrollTo({ left: 0, behavior: "instant" });
            setIndex(0);
          } else {
            setIndex(Math.max(0, Math.min(count - 1, Math.round(scrollLeft / clientWidth))));
          }
        }}
        ref={track}
        tabIndex={canRotate ? 0 : undefined}
      >
        {reviews.map((review, slide) => (
          <div
            aria-label={canRotate ? `${slide + 1} of ${count}` : undefined}
            aria-roledescription={canRotate ? "slide" : undefined}
            className="min-w-0 flex-[0_0_100%] snap-start snap-always px-1 pb-2"
            key={`${review.source}:${review.id}`}
            role="group"
          >
            <FeaturedReview className="max-w-none break-words" review={review} />
          </div>
        ))}
        {canRotate ? (
          <div aria-hidden className="min-w-0 flex-[0_0_100%] snap-start snap-always px-1 pb-2" ref={(element) => { if (element) element.inert = true; }}>
            <FeaturedReview className="max-w-none break-words" review={reviews[0]} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
