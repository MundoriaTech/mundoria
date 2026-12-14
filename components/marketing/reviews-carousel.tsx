"use client";

import { BadgeCheck, ChevronLeft, ChevronRight, Pause, Play, Star } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { GoogleMark } from "@/components/marketing/google-reviews-drawer";
import { TrustpilotMark } from "@/components/marketing/trustpilot-reviews";
import type { LandingReview } from "@/lib/marketing/landing-reviews";
import { cn } from "@/lib/utils";

/** Drift speed of the auto-scroll. Slow enough to read a card as it passes. */
const PIXELS_PER_SECOND = 26;
/** How long the carousel waits after a swipe, wheel or arrow press before drifting again. */
const RESUME_AFTER_MS = 3500;

function Stars({ rating }: { rating: number }) {
  return (
    <span aria-label={`${rating} out of 5 stars`} className="inline-flex gap-0.5" role="img">
      {Array.from({ length: 5 }, (_, index) => (
        <Star
          aria-hidden
          className={cn("size-4", index < Math.round(rating) ? "text-[#e2a83b]" : "text-[#e6dff0]")}
          fill="currentColor"
          key={index}
          strokeWidth={0}
        />
      ))}
    </span>
  );
}

function SourceLabel({ review }: { review: LandingReview }) {
  if (review.source === "google") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5a5470]">
        <GoogleMark className="size-3.5" />
        Google review
      </span>
    );
  }
  if (review.source === "trustpilot") {
    return (
      <span className="inline-flex items-center text-xs">
        <TrustpilotMark />
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#524096]">
      <BadgeCheck aria-hidden className="size-3.5" />
      Verified Mundoria booking
    </span>
  );
}

function ReviewCard({ copy, review }: { copy: boolean; review: LandingReview }) {
  // Google asks that the reviewer is named, and linked when Google gives a link.
  const name =
    review.source === "google" && review.authorUrl ? (
      <a className="hover:underline" href={review.authorUrl} rel="noopener noreferrer nofollow" tabIndex={copy ? -1 : undefined} target="_blank">
        {review.name}
      </a>
    ) : (
      review.name
    );

  return (
    <li
      aria-hidden={copy || undefined}
      className="flex w-[17.5rem] shrink-0 snap-start flex-col rounded-[1.4rem] border border-[#ece4f6] bg-white p-5 shadow-[0_1px_0_rgba(49,20,72,0.04),0_14px_34px_-18px_rgba(49,20,72,0.35)] sm:w-[21rem] sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        {review.rating ? <Stars rating={review.rating} /> : <span />}
        <SourceLabel review={review} />
      </div>
      {review.title ? <p className="mt-4 font-semibold text-[#1c133b]">{review.title}</p> : null}
      <blockquote className={cn("line-clamp-6 text-[0.95rem] leading-7 text-[#2a2140]", review.title ? "mt-1.5" : "mt-4")}>
        {review.quote ? `“${review.quote}”` : "Rated without a written comment."}
      </blockquote>
      <div className="mt-auto flex items-end justify-between gap-3 pt-5">
        <div className="flex min-w-0 items-center gap-2.5">
          {review.source === "google" && review.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img alt="" className="size-8 shrink-0 rounded-full" height={32} referrerPolicy="no-referrer" src={review.photoUrl} width={32} />
          ) : (
            <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-[#f1e7fd] text-sm font-bold text-[#4b2371]">
              {review.name.trim().charAt(0).toUpperCase() || "M"}
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[#1c133b]">{name}</p>
            {review.detail ? <p className="truncate text-xs text-[#6b6580]">{review.detail}</p> : null}
          </div>
        </div>
        {review.reviewUrl ? (
          <a
            className="shrink-0 text-xs font-semibold text-[#5b2f86] underline-offset-2 hover:underline"
            href={review.reviewUrl}
            rel="noopener noreferrer"
            tabIndex={copy ? -1 : undefined}
            target="_blank"
          >
            Read in full
          </a>
        ) : null}
      </div>
    </li>
  );
}

function SkeletonCards() {
  return (
    <ul aria-hidden className="flex gap-4 overflow-hidden px-4 sm:gap-5 sm:px-8">
      {Array.from({ length: 4 }, (_, index) => (
        <li className="h-[15.5rem] w-[17.5rem] shrink-0 rounded-[1.4rem] border border-[#ece4f6] bg-white/70 motion-safe:animate-pulse sm:w-[21rem]" key={index} />
      ))}
    </ul>
  );
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return reduced;
}

/**
 * Reviews on a slow, continuous drift. It stops while someone hovers,
 * focuses, swipes or scrolls it, when it is off screen, and for anyone who
 * prefers reduced motion (then it is a plain swipeable row). The pause button
 * stops it for good.
 */
export function ReviewsCarousel({
  label,
  loading = false,
  reviews,
}: {
  label: string;
  loading?: boolean;
  reviews: LandingReview[];
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [stopped, setStopped] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const [busyUntil, setBusyUntil] = useState(0);
  const [, forceTick] = useState(0);

  // Looping needs a second copy of the cards; it is hidden from screen readers.
  const loops = !reducedMotion && reviews.length > 2;
  const drifting = loops && !stopped && !hovered && !focused && onScreen && Date.now() >= busyUntil;

  const loopWidth = useCallback(() => {
    const list = scroller.current?.querySelector("ul");
    const first = list?.children[0] as HTMLElement | undefined;
    const copyStart = list?.children[reviews.length] as HTMLElement | undefined;
    return first && copyStart ? copyStart.offsetLeft - first.offsetLeft : 0;
  }, [reviews.length]);

  const markBusy = useCallback(() => {
    setBusyUntil(Date.now() + RESUME_AFTER_MS);
  }, []);

  // Re-check the pause window once it runs out.
  useEffect(() => {
    if (!busyUntil) return;
    const wait = busyUntil - Date.now();
    if (wait <= 0) return;
    const timer = window.setTimeout(() => forceTick((value) => value + 1), wait + 20);
    return () => window.clearTimeout(timer);
  }, [busyUntil]);

  useEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setOnScreen(Boolean(entry?.isIntersecting)), { threshold: 0.15 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [reviews.length]);

  useEffect(() => {
    const node = scroller.current;
    if (!drifting || !node) return;
    let frame = 0;
    let last = performance.now();
    let position = node.scrollLeft;
    const step = (now: number) => {
      const elapsed = Math.min(64, now - last);
      last = now;
      if (document.hidden) {
        frame = requestAnimationFrame(step);
        return;
      }
      // Pick up where a swipe or arrow press left it.
      if (Math.abs(node.scrollLeft - position) > 2) position = node.scrollLeft;
      position += (PIXELS_PER_SECOND * elapsed) / 1000;
      const width = loopWidth();
      if (width > 0 && position >= width) position -= width;
      node.scrollLeft = position;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [drifting, loopWidth]);

  function move(direction: 1 | -1) {
    const node = scroller.current;
    if (!node) return;
    markBusy();
    const card = node.querySelector("li");
    const distance = (card?.getBoundingClientRect().width ?? 320) + 20;
    if (loops) {
      const width = loopWidth();
      // Jump to the matching card in the other copy so the loop never runs out.
      if (direction === -1 && node.scrollLeft < distance) node.scrollLeft += width;
      if (direction === 1 && node.scrollLeft + distance >= width * 2 - node.clientWidth) node.scrollLeft -= width;
    }
    node.scrollBy({ behavior: reducedMotion ? "auto" : "smooth", left: direction * distance });
  }

  if (!reviews.length) {
    return loading ? <SkeletonCards /> : null;
  }

  const showControls = reviews.length > 1;

  return (
    <div
      aria-label={label}
      aria-roledescription="carousel"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
      onFocus={() => setFocused(true)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      role="region"
    >
      <div
        className={cn(
          "overflow-x-auto overscroll-x-contain pb-4 pt-1 [-ms-overflow-style:none] [mask-image:linear-gradient(90deg,transparent,#000_4%,#000_96%,transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          !loops && "snap-x snap-mandatory scroll-px-4 sm:scroll-px-8",
        )}
        onPointerDown={markBusy}
        onTouchStart={markBusy}
        onWheel={(event) => {
          if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) markBusy();
        }}
        ref={scroller}
        tabIndex={-1}
      >
        <ul className={cn("flex w-max gap-4 px-4 sm:gap-5 sm:px-8", !loops && "mx-auto")}>
          {reviews.map((review) => (
            <ReviewCard copy={false} key={review.id} review={review} />
          ))}
          {loops
            ? reviews.map((review) => <ReviewCard copy key={`copy-${review.id}`} review={review} />)
            : null}
        </ul>
      </div>

      {showControls ? (
        <div className="mt-3 flex items-center justify-center gap-2 px-4">
          <button
            aria-label="Previous reviews"
            className="grid size-11 place-items-center rounded-full border border-[#dccdef] bg-white text-[#311448] transition hover:border-[#311448] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b2f86] focus-visible:ring-offset-2"
            onClick={() => move(-1)}
            type="button"
          >
            <ChevronLeft aria-hidden className="size-5" />
          </button>
          {loops ? (
            <button
              aria-label={stopped ? "Play the reviews" : "Pause the reviews"}
              aria-pressed={stopped}
              className="grid size-11 place-items-center rounded-full border border-[#dccdef] bg-white text-[#311448] transition hover:border-[#311448] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b2f86] focus-visible:ring-offset-2"
              onClick={() => setStopped((value) => !value)}
              type="button"
            >
              {stopped ? <Play aria-hidden className="size-4" /> : <Pause aria-hidden className="size-4" />}
            </button>
          ) : null}
          <button
            aria-label="Next reviews"
            className="grid size-11 place-items-center rounded-full border border-[#dccdef] bg-white text-[#311448] transition hover:border-[#311448] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b2f86] focus-visible:ring-offset-2"
            onClick={() => move(1)}
            type="button"
          >
            <ChevronRight aria-hidden className="size-5" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
