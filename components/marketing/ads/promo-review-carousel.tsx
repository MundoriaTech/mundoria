"use client";

import { ArrowUpRight, BadgeCheck, ChevronLeft, ChevronRight, Star } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { GoogleMark } from "@/components/marketing/google-reviews-drawer";
import { StackedReview, useLandingReviewSources } from "@/components/marketing/landing/reviews-section";
import { freeHourReviews } from "@/lib/marketing/free-hour-reviews";
import type { LandingReview } from "@/lib/marketing/landing-reviews";

const ROTATION_DELAY_MS = 9000;
const ARROW_CLASS = "absolute top-0 z-10 inline-flex size-11 items-center justify-center rounded-full border border-[#e4d9ef] bg-white text-[#524096] shadow-[0_3px_10px_#25183714] transition hover:border-[#bba4db] hover:bg-[#f5f0fb] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6a45b8] sm:top-1/2 sm:-translate-y-1/2";

const GOOGLE_REVIEWS = "https://www.google.com/maps/place/Mundoria/@52.4908601,-2.0131076,17z/data=!4m8!3m7!1s0x48709706e769fe5d:0x5825970dacb515af!8m2!3d52.4908602!4d-2.0082367!9m1!1b1!16s%2Fg%2F11p2k70ys0";
const TRUSTPILOT_REVIEWS = "https://www.trustpilot.com/review/mundoria.co.uk#reviews";

function Rating({ score, count }: { score?: number; count?: number }) {
  const viewReviews = <span className="text-xs font-medium text-[#524096]">View reviews</span>;
  if (!score) return viewReviews;
  return (
    <span className="flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 sm:justify-center">
      <span className="inline-flex items-center gap-1 font-bold tabular-nums text-[#1c133b]">
        <Star aria-hidden className="size-4 fill-[#c79c66] text-[#c79c66]" />
        {score.toFixed(1)}/5
      </span>
      {count ? (
        <span className="text-xs text-[#5a5470]">{count.toLocaleString("en-GB")} {count === 1 ? "review" : "reviews"}</span>
      ) : viewReviews}
    </span>
  );
}

export function PromoReviewCarousel({
  reviews: ownReviews,
  googleRating,
  previewTrustScore,
}: {
  reviews: LandingReview[];
  googleRating?: { rating: number; reviewCount: number };
  previewTrustScore?: number;
}) {
  const { reviews: publishedReviews, google, trustpilot, fromBookings } = useLandingReviewSources(ownReviews);
  const googleScore = google ?? googleRating;
  // Count the displayed Mundoria ratings once, before pairing or cloning slides.
  const rated = [...freeHourReviews, ...fromBookings].flatMap(({ rating }) =>
    rating != null && rating >= 1 && rating <= 5 ? [rating] : [],
  );
  const average = rated.length ? rated.reduce((sum, score) => sum + score, 0) / rated.length : undefined;
  const sources = [
    { label: "Google", href: GOOGLE_REVIEWS, icon: <GoogleMark className="size-4" />, score: googleScore?.rating, count: googleScore?.reviewCount },
    { label: "Trustpilot", href: TRUSTPILOT_REVIEWS, icon: <Star aria-hidden className="size-4 fill-[#00a87e] text-[#00a87e]" />, score: trustpilot?.trustScore ?? previewTrustScore, count: trustpilot?.reviewCount },
    { label: "Mundoria", icon: <BadgeCheck aria-hidden className="size-4 text-[#524096]" />, score: average, count: rated.length },
  ];
  // Keep the supplied reviews in order and alternate with the existing feeds.
  const reviews: LandingReview[] = [];
  for (let i = 0; i < Math.max(freeHourReviews.length, publishedReviews.length); i += 1) {
    if (freeHourReviews[i]) reviews.push(freeHourReviews[i]);
    if (publishedReviews[i]) reviews.push(publishedReviews[i]);
  }
  return (
    <>
      <ul aria-label="Customer ratings" className="mx-auto mt-6 grid max-w-3xl divide-y divide-[#e4e1ea] overflow-hidden rounded-2xl border border-[#e4e1ea] text-sm sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {sources.map(({ label, href, icon, score, count }) => {
          const content = (
            <>
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#1c133b]">
                {icon}{label}
                {href && <ArrowUpRight aria-hidden className="size-3.5 text-[#655e76]" />}
              </span>
              <Rating count={count} score={score} />
            </>
          );
          const layout = "flex h-full items-center justify-between gap-2 px-4 py-3 sm:flex-col sm:py-4";
          return (
            <li key={label}>
              {href ? (
                <a className={`${layout} transition hover:bg-[#f5f0fb] focus-visible:outline-offset-[-3px]`} href={href} rel="noopener noreferrer" target="_blank">
                  {content}
                </a>
              ) : <div className={layout}>{content}</div>}
            </li>
          );
        })}
      </ul>
      <ReviewPairs reviews={reviews} />
    </>
  );
}

function ReviewPairs({ reviews }: { reviews: LandingReview[] }) {
  const track = useRef<HTMLDivElement>(null);
  const trackId = useId();
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(false);
  const [linkFocused, setLinkFocused] = useState(false);
  const [touching, setTouching] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(true);
  const pairs: LandingReview[][] = [];
  for (let i = 0; i < reviews.length; i += 2) {
    // Wrap an odd final review around to the first one to keep the pair full.
    const second = reviews[i + 1] ?? (i > 0 ? reviews[0] : undefined);
    pairs.push(second ? [reviews[i], second] : [reviews[i]]);
  }
  const count = pairs.length;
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
      className={canRotate ? "relative mx-auto mt-8 max-w-[70rem] pt-14 sm:mt-10 sm:px-14 sm:pt-0" : "mx-auto mt-8 max-w-[55rem] sm:mt-10"}
      role="group"
    >
      {canRotate ? (
        <>
          <button
            aria-controls={trackId}
            aria-label="Previous reviews"
            className={`${ARROW_CLASS} right-[3.25rem] sm:left-0 sm:right-auto`}
            onClick={() => move(-1)}
            type="button"
          >
            <ChevronLeft aria-hidden className="size-5" />
          </button>
          <button
            aria-controls={trackId}
            aria-label="Next reviews"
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
        {(canRotate ? [...pairs, pairs[0]] : pairs).map((pair, slide) => {
          const clone = slide === count;
          return (
            <div
              aria-hidden={clone || undefined}
              aria-label={canRotate && !clone ? `${slide + 1} of ${count}` : undefined}
              aria-roledescription={canRotate ? "slide" : undefined}
              className="grid min-w-0 flex-[0_0_100%] snap-start snap-always content-start gap-4 px-1 pb-2 md:grid-cols-2 md:gap-6"
              key={clone ? "loop" : slide}
              ref={clone ? (element) => { if (element) element.inert = true; } : undefined}
              role="group"
            >
              {pair.map((review) => (
                <div
                  className="min-w-0 break-words rounded-2xl border border-[#e6e1ee] bg-[#fbf9fd] p-5 lg:p-6"
                  key={`${review.source}:${review.id}`}
                >
                  <StackedReview review={review} showRule={false} />
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
