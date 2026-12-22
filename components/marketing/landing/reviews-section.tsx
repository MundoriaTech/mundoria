"use client";

import { Star } from "lucide-react";

import {
  GoogleMark,
  useGoogleReviews,
} from "@/components/marketing/google-reviews-drawer";
import { TrustpilotMark, useTrustpilotReviews } from "@/components/marketing/trustpilot-reviews";
import type { LandingReview } from "@/lib/marketing/landing-reviews";
import { cn } from "@/lib/utils";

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

function SourceBadge({ review }: { review: LandingReview }) {
  if (review.source === "trustpilot") return <TrustpilotMark />;
  if (review.source !== "google") return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#3c4043]">
      <GoogleMark className="h-3.5 w-3.5" />
      Google Maps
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

export function FeaturedReview({ review }: { review: LandingReview }) {
  const hideCustomerLabels = review.source !== "google" && review.source !== "trustpilot";
  const showAuthor = review.name && !(hideCustomerLabels && CUSTOMER_LABEL.test(review.name.trim()));
  const showDetail = review.detail && !(hideCustomerLabels && CUSTOMER_LABEL.test(review.detail.trim()));
  return (
    <div className="max-w-none break-words">
      <div className="flex flex-wrap items-center gap-3">
        <ReviewStars score={review.rating} />
        <SourceBadge review={review} />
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
