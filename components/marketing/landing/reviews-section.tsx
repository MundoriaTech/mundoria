"use client";

import { BadgeCheck, Star } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import {
  GoogleMark,
  GoogleReviewsButton,
  useGoogleReviews,
} from "@/components/marketing/google-reviews-drawer";
import { TrustpilotReviewsLink, TrustpilotMark, useTrustpilotReviews } from "@/components/marketing/trustpilot-reviews";
import type { LandingReview } from "@/lib/marketing/landing-reviews";
import { cn } from "@/lib/utils";

const ROTATE_MS = 4000;
const VISIBLE_STACK = 3;

/** Opacity only - no movement, so reading stays easy. */
const REVIEW_MOTION = "dissolve" as ReviewMotion;

type ReviewMotion = "crossfade" | "dissolve" | "rise" | "slide" | "stagger";

const MOTION_CLASS: Record<
  ReviewMotion,
  { in: string; out: string; stagger?: boolean }
> = {
  crossfade: {
    in: "reviews-motion-crossfade-in",
    out: "reviews-motion-crossfade-out",
  },
  dissolve: {
    in: "reviews-motion-dissolve-in",
    out: "reviews-motion-dissolve-out",
  },
  rise: {
    in: "reviews-motion-rise-in",
    out: "reviews-motion-rise-out",
  },
  slide: {
    in: "reviews-motion-slide-in",
    out: "reviews-motion-slide-out",
  },
  stagger: {
    in: "reviews-motion-stagger-in",
    out: "reviews-motion-stagger-out",
    stagger: true,
  },
};

export function QuoteMark() {
  return (
    <svg
      aria-hidden
      className="mb-5 h-10 w-14 text-[#6a45b8] sm:h-12 sm:w-[4.25rem]"
      fill="currentColor"
      height="48"
      viewBox="0 0 64 48"
      width="64"
    >
      <path d="M12.8 48C7.2 48 2.8 43.4 2.8 37.4 2.8 24.6 11.6 12.8 26 4.8L30.4 11.2C20.8 17.2 15.6 24.2 15.6 31.4c0 2.2.6 4 1.8 5.4 1.4-1 3.2-1.6 5.2-1.6 5 0 8.8 3.6 8.8 8.6S27.6 48 22.6 48h-9.8zm30.4 0c-5.6 0-10-4.6-10-10.6 0-12.8 8.8-24.6 23.2-32.6L61 11.2C51.4 17.2 46.2 24.2 46.2 31.4c0 2.2.6 4 1.8 5.4 1.4-1 3.2-1.6 5.2-1.6 5 0 8.8 3.6 8.8 8.6S63.6 48 58.6 48H43.2z" />
    </svg>
  );
}

function ReviewStars({ score }: { score: number | null | undefined }) {
  if (score == null || score <= 0) return null;
  return (
    <span
      aria-label={`${score.toFixed(1)} out of 5`}
      className="inline-flex gap-0.5 text-[#c79c66]"
    >
      {Array.from({ length: 5 }, (_, index) => {
        const fill = Math.max(0, Math.min(1, score - index));
        return (
          <span className="relative size-3.5" key={index}>
            <Star
              aria-hidden
              className="absolute inset-0 size-3.5 text-[#e8e0d4]"
              fill="currentColor"
              strokeWidth={0}
            />
            <span
              aria-hidden
              className="absolute inset-y-0 left-0 overflow-hidden text-[#c79c66]"
              style={{ width: `${fill * 100}%` }}
            >
              <Star className="size-3.5" fill="currentColor" strokeWidth={0} />
            </span>
          </span>
        );
      })}
    </span>
  );
}

function SourceBadge({ review, plain }: { review: LandingReview; plain?: boolean }) {
  const style = plain ? "text-xs font-medium text-[#524096]" : "rounded-full px-2.5 py-1 text-xs";
  if (review.source === "customer") {
    return (
      <span className={cn(style, "font-medium text-[#524096]", !plain && "bg-[#f3eef8]")}>
        Mundoria customer
      </span>
    );
  }
  if (review.source === "trustpilot") {
    return <span className={cn(style, "inline-flex items-center gap-1.5", !plain && "border border-[#e8eaed] bg-white")}><TrustpilotMark /></span>;
  }
  if (review.source === "google") {
    return (
      <span className={cn(style, "inline-flex items-center gap-1.5 font-medium text-[#3c4043]", !plain && "border border-[#e8eaed] bg-white")}>
        <GoogleMark className="h-3.5 w-3.5" />
        Google Maps
      </span>
    );
  }
  return (
    <span className={cn(style, "inline-flex items-center gap-1.5 font-medium text-[#524096]", !plain && "bg-[#f3eef8]")}>
      <BadgeCheck aria-hidden className="h-3.5 w-3.5" strokeWidth={2} />
      Verified Mundoria booking
    </span>
  );
}

/** Google requires the reviewer's name (linked when Google gives a link). */
function ReviewAuthor({ className, review }: { className: string; review: LandingReview }) {
  const name =
    review.source === "google" && review.authorUrl ? (
      <a className="hover:underline" href={review.authorUrl} rel="noopener noreferrer nofollow" target="_blank">
        {review.name}
      </a>
    ) : (
      review.name
    );
  return (
    <p className={cn("flex items-center gap-2", className)}>
      {review.source === "google" && review.photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img alt="" className="h-6 w-6 rounded-full" height={24} referrerPolicy="no-referrer" src={review.photoUrl} width={24} />
      ) : null}
      <span>{name}</span>
    </p>
  );
}

function ReviewOriginalLink({ review }: { review: LandingReview }) {
  return review.reviewUrl ? <a className="mt-2 inline-block text-xs underline text-[#5a5470]" href={review.reviewUrl} rel="noopener noreferrer" target="_blank">View on {review.source === "google" ? "Google Maps" : "Trustpilot"}</a> : null;
}

const CUSTOMER_LABEL = /^(?:verified\s+)?(?:mundoria\s+)?(?:customer|booking)$/i;

export function FeaturedReview({ className, paired, review }: {
  className?: string;
  paired?: boolean;
  review: LandingReview;
}) {
  const hideCustomerLabels = paired && review.source !== "google" && review.source !== "trustpilot";
  const showAuthor = review.name && !(hideCustomerLabels && CUSTOMER_LABEL.test(review.name.trim()));
  const showDetail = review.detail && !(hideCustomerLabels && CUSTOMER_LABEL.test(review.detail.trim()));
  return (
    <div className={className ?? "max-w-xl"}>
      {!paired && <QuoteMark />}
      <div className="flex flex-wrap items-center gap-3">
        <ReviewStars score={review.rating} />
        {!hideCustomerLabels && <SourceBadge plain={paired} review={review} />}
      </div>
      {review.title ? <p className="mt-3 font-semibold text-[#1c133b]">{review.title}</p> : null}
      <p className="mt-3 text-[1.15rem] font-medium leading-[1.45] tracking-[-0.015em] text-[#1c133b] sm:text-[1.35rem] sm:leading-[1.4]">
        {review.quote ? `“${review.quote}”` : "Rating only — no written comment."}
      </p>
      {showAuthor && <ReviewAuthor className="mt-8 text-base font-semibold text-[#1c133b]" review={review} />}
      {showDetail ? (
        <p className={cn("text-sm text-[#6b6578]", showAuthor ? "mt-1" : "mt-8")}>{review.detail}</p>
      ) : null}
      <ReviewOriginalLink review={review} />
    </div>
  );
}

function StackedReview({
  review,
  showRule,
}: {
  review: LandingReview;
  showRule: boolean;
}) {
  return (
    <article className={cn(showRule && "border-t border-[#e6e1ee] pt-6")}>
      <div className="flex flex-wrap items-center gap-2.5">
        <ReviewStars score={review.rating} />
        <SourceBadge review={review} />
      </div>
      {review.title ? <p className="mt-2 font-semibold text-[#1c133b]">{review.title}</p> : null}
      <p className="mt-2 text-[0.98rem] leading-7 text-[#1c133b] sm:text-[1.05rem] sm:leading-7">
        {review.quote ? `“${review.quote}”` : "Rating only — no written comment."}
      </p>
      <ReviewAuthor className="mt-4 text-sm font-semibold text-[#1c133b]" review={review} />
      {review.detail ? (
        <p className="mt-0.5 text-sm text-[#6b6578]">{review.detail}</p>
      ) : null}
      <ReviewOriginalLink review={review} />
    </article>
  );
}

function uniqueReviews(reviews: LandingReview[]) {
  const unique: LandingReview[] = [];
  const seen = new Set<string>();
  for (const review of reviews) {
    const key = `${review.source ?? "mundoria"}:${review.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(review);
  }
  return unique;
}

function windowAt(reviews: LandingReview[], offset: number) {
  const count = reviews.length;
  if (!count) {
    return { featured: null as LandingReview | null, stacked: [] as LandingReview[] };
  }
  const featured = reviews[offset % count]!;
  const stacked: LandingReview[] = [];
  for (let i = 1; i <= Math.min(VISIBLE_STACK, count - 1); i += 1) {
    stacked.push(reviews[(offset + i) % count]!);
  }
  return { featured, stacked };
}

function ReviewWindow({
  enter,
  featured,
  motion,
  stacked,
}: {
  enter: boolean;
  featured: LandingReview;
  motion: ReviewMotion;
  stacked: LandingReview[];
}) {
  const classes = MOTION_CLASS[motion];
  const phase = enter ? classes.in : classes.out;

  if (classes.stagger) {
    return (
      <div className="grid gap-12 md:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] md:items-start md:gap-14 lg:gap-20">
        <div
          className={phase}
          style={enter ? { animationDelay: "0ms" } : undefined}
        >
          <FeaturedReview review={featured} />
        </div>
        <div className="flex flex-col gap-6">
          {stacked.map((review, index) => (
            <div
              className={phase}
              key={review.id}
              style={
                enter ? { animationDelay: `${120 + index * 90}ms` } : undefined
              }
            >
              <StackedReview review={review} showRule={index > 0} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={cn("grid gap-12 md:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] md:items-start md:gap-14 lg:gap-20", phase)}>
      <FeaturedReview review={featured} />
      <div className="flex flex-col gap-6">
        {stacked.map((review, index) => (
          <StackedReview
            key={review.id}
            review={review}
            showRule={index > 0}
          />
        ))}
      </div>
    </div>
  );
}

export function useLandingReviewSources(ownReviews: LandingReview[]) {
  // Alternate sources without filtering by star rating.
  // Google reviews are shown word for word and credited to their author.
  const { data: google } = useGoogleReviews();
  const trustpilot = useTrustpilotReviews();
  const fromGoogle: LandingReview[] = (google?.reviews ?? [])
    .map((review) => ({
      authorUrl: review.authorUrl,
      detail: review.relativeTime,
      id: `google-${review.id}`,
      name: review.author,
      photoUrl: review.photoUrl,
      reviewUrl: review.reviewUrl,
      quote: review.text,
      rating: review.rating,
      source: "google" as const,
    }));
  const fromTrustpilot: LandingReview[] = (trustpilot?.reviews ?? []).map((review) => ({
    id: `trustpilot-${review.id}`,
    name: review.name,
    title: review.title,
    quote: review.text,
    rating: review.rating,
    detail: new Date(review.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }),
    reviewUrl: review.url,
    source: "trustpilot",
  }));
  const fromBookings = ownReviews.map((review) => ({ ...review, source: "mundoria" as const }));
  const reviews: LandingReview[] = [];
  for (let i = 0; i < Math.max(fromBookings.length, fromGoogle.length, fromTrustpilot.length); i += 1) {
    if (fromBookings[i]) reviews.push(fromBookings[i]);
    if (fromGoogle[i]) reviews.push(fromGoogle[i]);
    if (fromTrustpilot[i]) reviews.push(fromTrustpilot[i]);
  }
  return { fromBookings, google, reviews: uniqueReviews(reviews), trustpilot };
}

export function ReviewsSection({
  description,
  heading = "Cleaning reviews in Birmingham",
  reviews: ownReviews = [],
}: {
  description?: string;
  heading?: string;
  reviews?: LandingReview[];
}) {
  const { fromBookings, google, reviews, trustpilot } = useLandingReviewSources(ownReviews);
  // Our own score, kept separate from Google's (never merged into one figure).
  const rated = fromBookings.filter((review) => (review.rating ?? 0) > 0);
  const ownAverage = rated.length
    ? rated.reduce((sum, review) => sum + Number(review.rating), 0) / rated.length
    : null;

  const filterId = useId();
  const [ratingFilter, setRatingFilter] = useState("all");
  const unique = reviews.filter((review) => ratingFilter === "all" || (ratingFilter === "4-5" ? review.rating === 4 || review.rating === 5 : review.rating === Number(ratingFilter)));
  const canRotate = unique.length > 1;

  const [offset, setOffset] = useState(0);
  const [paused, setPaused] = useState(false);
  // Keep the outgoing set briefly so enter/exit can overlap (true crossfade).
  const [outgoing, setOutgoing] = useState<number | null>(null);
  const offsetRef = useRef(offset);
  offsetRef.current = offset;

  useEffect(() => {
    if (!canRotate || paused) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      const current = offsetRef.current;
      setOutgoing(current);
      setOffset((current + 1) % unique.length);
    }, ROTATE_MS);

    return () => window.clearInterval(timer);
  }, [canRotate, paused, unique.length]);

  useEffect(() => {
    if (outgoing == null) return;
    const clear = window.setTimeout(() => setOutgoing(null), 520);
    return () => window.clearTimeout(clear);
  }, [outgoing]);

  const incoming = windowAt(unique, offset);
  const leaving =
    outgoing == null ? null : windowAt(unique, outgoing);

  return (
    <section className="bg-white px-4 py-14 sm:px-8 sm:py-20" id="reviews">
      <div className="mx-auto max-w-6xl">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-balance text-[1.65rem] font-semibold leading-[1.15] tracking-[-0.03em] text-[#1c133b] sm:text-[1.9rem] lg:text-[2.1rem]">
            {heading}
          </h2>
          {description ? (
            <p className="mt-3 text-base leading-7 text-[#5a5470]">
              {description}
            </p>
          ) : null}
          <div className={cn("flex flex-wrap justify-center gap-3", description ? "mt-6" : "mt-5")}>
            <GoogleReviewsButton />
            {trustpilot ? <TrustpilotReviewsLink data={trustpilot} /> : null}
            {ownAverage != null ? (
              <span
                aria-label={`${ownAverage.toFixed(1)} out of 5 from ${rated.length} verified Mundoria bookings`}
                className="inline-flex items-center gap-3 rounded-full border border-[#e8e0f4] bg-white px-3.5 py-2 text-left shadow-[0_1px_2px_rgba(60,64,67,0.08),0_8px_24px_rgba(60,64,67,0.08)]"
              >
                <BadgeCheck aria-hidden className="h-6 w-6 shrink-0 text-[#524096]" strokeWidth={1.8} />
                <span className="flex flex-col">
                  <span className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold tracking-[-0.02em] text-[#202124]">{ownAverage.toFixed(1)}</span>
                    <ReviewStars score={ownAverage} />
                  </span>
                  <span className="text-[11px] font-medium leading-4 text-[#5f6368]">
                    {rated.length} verified booking{rated.length === 1 ? "" : "s"}
                  </span>
                </span>
              </span>
            ) : null}
          </div>
        </div>

        {reviews.length > 0 ? (
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3 text-sm text-[#5a5470]">
            <label htmlFor={filterId}>Filter by rating</label>
            <select id={filterId} className="rounded-full border border-[#e6e1ee] bg-white px-4 py-2 text-[#1c133b]" value={ratingFilter} onChange={(event) => { setRatingFilter(event.target.value); setOffset(0); setOutgoing(null); }}>
              <option value="all">All ratings</option>
              <option value="4-5">4 and 5 stars</option>
              <option value="5">5 stars</option>
              <option value="4">4 stars</option>
              <option value="3">3 stars</option>
              <option value="2">2 stars</option>
              <option value="1">1 star</option>
            </select>
            <span aria-live="polite">{unique.length} {ratingFilter === "all" ? "available" : "matching"} review{unique.length === 1 ? "" : "s"}</span>
          </div>
        ) : null}
        {incoming.featured ? (
          <div
            className="relative mt-10 md:mt-12"
            onBlurCapture={() => setPaused(false)}
            onFocusCapture={() => setPaused(true)}
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
          >
            {leaving?.featured ? (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0"
                key={`out-${outgoing}`}
              >
                <ReviewWindow
                  enter={false}
                  featured={leaving.featured}
                  motion={REVIEW_MOTION}
                  stacked={leaving.stacked}
                />
              </div>
            ) : null}
            <div key={`in-${offset}`}>
              <ReviewWindow
                enter
                featured={incoming.featured}
                motion={REVIEW_MOTION}
                stacked={incoming.stacked}
              />
            </div>
          </div>
        ) : (
          <p className="mt-6 max-w-xl text-sm leading-6 text-[#5a5470]">
            {ratingFilter !== "all" ? "No available reviews match this rating. Choose All ratings to see the full available selection." : "We only publish reviews written by customers after a completed booking, or reviews published on our external review profiles."}
          </p>
        )}
        {google || trustpilot ? <p className="mt-6 text-center text-xs leading-5 text-[#5a5470]">Reviews alternate between available sources. {google ? (google.source === "business-profile" ? "All Google reviews, ordered by last update. " : "Google Maps supplies up to five reviews ordered by relevance. ") : ""}{trustpilot ? "Trustpilot supplies a selection of up to 12 recent public reviews, without a star-rating filter. " : ""}External reviews are not necessarily verified Mundoria bookings.</p> : null}
      </div>
    </section>
  );
}
