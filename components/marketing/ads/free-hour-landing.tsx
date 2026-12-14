"use client";

import { LazyImage as Image } from "@/components/shared/lazy-image";
import { ArrowUpRight, BadgeCheck, Check, ChevronDown, Copy, Star } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";

import { CrmLink } from "@/components/analytics/crm-link";
import { AuthPhoneField } from "@/components/auth/auth-phone-field";
import { GoogleMark, useGoogleReviews } from "@/components/marketing/google-reviews-drawer";
import { LANDING_NAV_BLOCK } from "@/components/marketing/landing/nav-metrics";
import { ReviewsCarousel } from "@/components/marketing/reviews-carousel";
import { TrustpilotMark, useTrustpilotReviews } from "@/components/marketing/trustpilot-reviews";
import { FieldError } from "@/components/shared/action-error";
import { Input } from "@/components/ui/input";
import { getAttribution } from "@/lib/analytics/attribution";
import {
  FIRST_VISIT_OFFER_MAX_SESSION_HOURS,
  FIRST_VISIT_OFFER_MIN_HOURS,
  FREE_HOUR_PROMO_CODE,
} from "@/lib/bookings/first-visit-offer";
import type { LandingReview } from "@/lib/marketing/landing-reviews";
import { cn } from "@/lib/utils";

const HERO_IMAGE = "/images/marketing/free-hour-living-room.webp";
const INCLUDED_IMAGE = "/images/marketing/domestic/domestic-cleaning.jpg";
const BOOK_HREF = "/booking/new?category=residential";
const CLAIM_ID = "claim";
const SOURCE = "book-2-get-1-free";
const TRUSTPILOT_PROFILE_URL = "https://www.trustpilot.com/review/mundoria.co.uk";
const GOOGLE_LISTING_URL = "https://www.google.com/maps/place/Mundoria/@52.4908601,-2.0131076,17z/data=!4m8!3m7!1s0x48709706e769fe5d:0x5825970dacb515af!8m2!3d52.4908602!4d-2.0082367!9m1!1b1!16s%2Fg%2F11p2k70ys0";
const PAGE_WIDTH = "mx-auto w-full max-w-6xl px-4 sm:px-8";
const FREE_HOUR_TERMS = "The free hour covers cleaning time. If you add cleaning products or equipment, they're charged for every hour of the visit, including the free one.";

/** Brand icon set: lavender fill, ink outline, gold or purple accent. */
const ICONS = "/images/marketing/icons";

const TRUST_POINTS = [
  {
    body: "Add a card when you book. The payment is taken after your visit, not before.",
    icon: `${ICONS}/pay-after-clean.svg`,
    title: "Pay after your clean",
  },
  {
    body: "Every cleaner is interviewed and onboarded by our team before they take a booking.",
    icon: `${ICONS}/cleaners-confident.svg`,
    title: "Trusted, experienced cleaners",
  },
  {
    body: "Each cleaner passes a DBS check before their first visit to a home.",
    icon: `${ICONS}/dbs-mark.svg`,
    title: "All cleaners DBS checked",
  },
];

const INCLUDED = [
  "Kitchens and bathrooms",
  "Bedrooms and living areas",
  "Floors throughout",
  "Dusting and reachable surfaces",
  "Other routine tasks you add to the booking",
];

const STEPS = [
  {
    body: `Your code is ${FREE_HOUR_PROMO_CODE}. Copy it now, or leave your details and we'll keep it with your offer.`,
    icon: `${ICONS}/promo-code-mark.svg`,
    title: "Get your code",
  },
  {
    body: `Choose weekly, fortnightly or monthly home cleaning, with at least ${FIRST_VISIT_OFFER_MIN_HOURS} hours per visit.`,
    icon: `${ICONS}/appointment-mark.svg`,
    title: "Book a regular clean",
  },
  {
    body: "Enter the code at checkout. Your first visit gets an extra hour of cleaning at no cost.",
    icon: `${ICONS}/hours-mark.svg`,
    title: "Get the extra hour",
  },
];

const FAQS = [
  {
    answer: `It's for your first regular cleaning booking with Mundoria. Enter ${FREE_HOUR_PROMO_CODE} at checkout and the extra hour is added to your first visit.`,
    question: "Who can use the free hour?",
  },
  {
    answer: `Home cleaning booked weekly, fortnightly or monthly, with at least ${FIRST_VISIT_OFFER_MIN_HOURS} hours per visit. Visits from ${FIRST_VISIT_OFFER_MIN_HOURS} to ${FIRST_VISIT_OFFER_MAX_SESSION_HOURS} hours qualify.`,
    question: "Which bookings qualify?",
  },
  {
    answer: FREE_HOUR_TERMS,
    question: "Do cleaning products cost extra in the free hour?",
  },
  {
    answer: "You add a card when you book, and the payment is taken after your clean. You see the full price, including any extras, before you confirm.",
    question: "When do I pay?",
  },
  {
    answer: "Every Mundoria cleaner is DBS checked before they can take bookings, and you can see your cleaner's details and message them from your booking.",
    question: "Who will clean my home?",
  },
];

function scrollToClaim() {
  const card = document.getElementById(CLAIM_ID);
  if (!card) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  card.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
  window.setTimeout(() => card.querySelector<HTMLInputElement>("input:not([readonly])")?.focus({ preventScroll: true }), reduced ? 0 : 450);
}

function BookLink({ className, label = "Book a regular clean", position }: { className?: string; label?: string; position: string }) {
  return (
    <CrmLink
      className={className}
      crmEvent="booking_cta_click"
      crmPayload={{ action: label, item: SOURCE, position }}
      href={BOOK_HREF}
    >
      {label}
    </CrmLink>
  );
}

function FreeHourCode({ className, tone = "light" }: { className?: string; tone?: "dark" | "light" }) {
  const codeField = useRef<HTMLInputElement>(null);
  const [copyStatus, setCopyStatus] = useState<"copied" | "manual" | null>(null);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(FREE_HOUR_PROMO_CODE);
      setCopyStatus("copied");
    } catch {
      codeField.current?.focus();
      codeField.current?.select();
      setCopyStatus("manual");
    }
  }

  return (
    <div className={className}>
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-2xl border border-dashed px-3 py-1.5",
          tone === "light" ? "border-[#b892e6] bg-[#f6eeff]" : "border-[#ffdc90]/60 bg-white/5",
        )}
      >
        <label className="flex min-w-0 items-baseline gap-2">
          <span className={cn("text-xs font-medium", tone === "light" ? "text-[#5a5470]" : "text-white/70")}>Code</span>
          <Input
            aria-label="Promo code"
            className={cn(
              "auth-inset-input h-auto min-h-11 min-w-0 border-0 bg-transparent px-0 text-2xl font-extrabold tracking-[0.06em] focus-visible:bg-transparent",
              tone === "light" ? "text-[#35134e]" : "!text-[#ffdc90]",
            )}
            readOnly
            ref={codeField}
            value={FREE_HOUR_PROMO_CODE}
          />
        </label>
        <button
          className={cn(
            "inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2",
            tone === "light"
              ? "bg-white text-[#4b237e] shadow-sm hover:bg-[#fbf8ff] focus-visible:ring-[#5b2f86]"
              : "bg-[#ffdc90] text-[#311448] hover:bg-[#ffe7b0] focus-visible:ring-white",
          )}
          onClick={() => void copyCode()}
          type="button"
        >
          {copyStatus === "copied" ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
          {copyStatus === "copied" ? "Copied" : "Copy"}
        </button>
      </div>
      <p aria-live="polite" className={copyStatus ? cn("mt-1.5 text-xs", tone === "light" ? "text-[#524096]" : "text-white/80") : "sr-only"}>
        {copyStatus === "copied" ? "Code copied. Paste it at checkout." : null}
        {copyStatus === "manual" ? "The code is selected. Copy it to use at checkout." : null}
      </p>
    </div>
  );
}

/** The first visit, drawn as hours: two paid, one free. */
function HourBar() {
  return (
    <figure className="mt-8 max-w-md">
      <div aria-hidden className="grid grid-cols-3 gap-1.5">
        {["Hour 1", "Hour 2"].map((hour) => (
          <span className="flex h-12 items-center justify-center rounded-md border border-white/25 bg-white/10 text-sm font-semibold text-white/85 first:rounded-l-2xl" key={hour}>
            {hour}
          </span>
        ))}
        <span className="relative h-12 rounded-r-2xl rounded-l-md border border-dashed border-[#ffdc90]/70">
          <span className="free-hour-fill absolute inset-0 flex items-center justify-center rounded-r-2xl rounded-l-md bg-[#ffdc90] text-sm font-extrabold text-[#311448] shadow-[0_0_28px_rgba(255,220,144,0.45)]">
            Hour 3 free
          </span>
        </span>
      </div>
      <figcaption className="mt-2.5 text-sm text-white/80">
        Your first visit: you pay for 2 hours of cleaning and get the third free.
      </figcaption>
    </figure>
  );
}

type GoogleData = ReturnType<typeof useGoogleReviews>["data"];
type TrustpilotData = ReturnType<typeof useTrustpilotReviews>;

function RatingChips({ google, trustpilot }: { google: GoogleData; trustpilot: TrustpilotData }) {
  const chip = "inline-flex min-h-11 items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/20";

  return (
    <div className="mt-7 flex flex-wrap gap-2.5">
      <a className={chip} href={google?.listingUrl ?? GOOGLE_LISTING_URL} rel="noopener noreferrer" target="_blank">
        <span className="grid size-6 place-items-center rounded-full bg-white">
          <GoogleMark className="size-4" />
        </span>
        {google && google.reviewCount > 0 ? (
          <span>
            {google.rating.toFixed(1)} <Star aria-hidden className="inline size-3.5 -translate-y-px fill-[#ffdc90] text-[#ffdc90]" /> on Google
          </span>
        ) : (
          <span>Google reviews</span>
        )}
        <ArrowUpRight aria-hidden className="size-3.5 opacity-70" />
      </a>
      <a className={chip} href={TRUSTPILOT_PROFILE_URL} rel="noopener noreferrer" target="_blank">
        <Star aria-hidden className="size-4 fill-[#00b67a] text-[#00b67a]" />
        {trustpilot && trustpilot.reviewCount > 0 ? (
          <span>TrustScore {trustpilot.trustScore.toFixed(1)}</span>
        ) : (
          <span>Trustpilot</span>
        )}
        <ArrowUpRight aria-hidden className="size-3.5 opacity-70" />
      </a>
    </div>
  );
}

function ClaimCard() {
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [nationalNumber, setNationalNumber] = useState("");
  const [email, setEmail] = useState("");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const params = new URLSearchParams(window.location.search);
      const attribution = getAttribution();
      const response = await fetch("/api/callback-leads", {
        body: JSON.stringify({
          attribution,
          email,
          fullName,
          intent: "free_hour_offer",
          phone: nationalNumber,
          source: SOURCE,
          utmCampaign: params.get("utm_campaign") ?? attribution.utm_campaign ?? null,
          utmMedium: params.get("utm_medium") ?? attribution.utm_medium ?? null,
          utmSource: params.get("utm_source") ?? attribution.utm_source ?? null,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setError(payload?.error ?? "Something went wrong. Please try again.");
        return;
      }
      setSubmitted(true);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="scroll-mt-28 rounded-[1.75rem] bg-white p-5 text-[#1c133b] shadow-[0_30px_70px_-30px_rgba(16,6,28,0.75)] ring-1 ring-black/5 sm:p-7"
      id={CLAIM_ID}
    >
      {submitted ? (
        <div aria-live="polite" className="space-y-4">
          <span className="grid size-12 place-items-center rounded-full bg-[#ecfdf3] text-[#13795b]">
            <Check aria-hidden className="size-6" />
          </span>
          <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-[#311448]">Your offer code is ready</h2>
          <p className="text-[15px] leading-6 text-[#5a5470]">
            Use your code at checkout on your first eligible regular cleaning booking.
          </p>
          <FreeHourCode />
          <BookLink
            className="inline-flex h-12 w-full items-center justify-center rounded-full bg-[#311448] px-6 text-sm font-semibold text-white transition hover:bg-[#46205f]"
            position="claim-card"
          />
        </div>
      ) : (
        <form className="space-y-4" onSubmit={onSubmit}>
          <div>
            <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-[#311448]">Get your free cleaning hour</h2>
            <p className="mt-1.5 text-sm leading-6 text-[#5a5470]">
              Use this code at checkout. Leave your details and we&apos;ll keep the offer with your name.
            </p>
          </div>

          <FreeHourCode />

          <div className="space-y-3">
            <label className="block space-y-1.5 text-sm font-medium" htmlFor="free-hour-name">
              <span className="block">Full name</span>
              <Input
                autoComplete="name"
                className="auth-inset-input rounded-xl border-[#e4e0eb] !bg-[#f6f5f8] font-normal"
                id="free-hour-name"
                name="fullName"
                onChange={(event) => setFullName(event.target.value)}
                required
                value={fullName}
              />
            </label>
            <AuthPhoneField
              htmlFor="free-hour-phone"
              label="Phone number"
              nationalNumber={nationalNumber}
              onNationalNumberChange={setNationalNumber}
              required
            />
            <label className="block space-y-1.5 text-sm font-medium" htmlFor="free-hour-email">
              <span className="block">Email address</span>
              <Input
                autoComplete="email"
                className="auth-inset-input rounded-xl border-[#e4e0eb] !bg-[#f6f5f8] font-normal"
                id="free-hour-email"
                name="email"
                onChange={(event) => setEmail(event.target.value)}
                required
                type="email"
                value={email}
              />
            </label>
          </div>

          {error ? <FieldError message={error} /> : null}

          <button
            aria-busy={submitting || undefined}
            className="inline-flex h-12 w-full items-center justify-center rounded-full bg-gradient-to-r from-[#311044] via-[#5b257e] to-[#35104f] px-6 text-sm font-semibold text-white shadow-[0_12px_24px_-12px_rgba(49,16,68,0.9)] transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5b2f86] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={submitting}
            type="submit"
          >
            {submitting ? "Sending…" : "Get my offer"}
          </button>

          <p className="text-[12.5px] leading-5 text-[#6b6580]">
            Please review our{" "}
            <Link className="font-semibold text-[#5b2f86] underline-offset-2 hover:underline" href="/privacy">
              Privacy Policy
            </Link>{" "}
            for more details.
          </p>
        </form>
      )}
    </div>
  );
}

function Hero({ fromLabel, google, trustpilot }: { fromLabel: string; google: GoogleData; trustpilot: TrustpilotData }) {
  return (
    <section className="relative isolate overflow-hidden bg-[#251237] text-white">
      <Image
        alt=""
        className="object-cover object-[70%_50%] opacity-70 lg:opacity-100"
        fill
        priority
        sizes="100vw"
        src={HERO_IMAGE}
      />
      <div
        aria-hidden
        className="absolute inset-0 bg-[linear-gradient(180deg,#251237f2_0%,#2a1440e6_55%,#251237_100%)] lg:bg-[linear-gradient(90deg,#251237_0%,#2a1440f0_40%,#2c174ea6_70%,#2c174e66_100%)]"
      />
      <div
        className={cn(PAGE_WIDTH, "relative grid gap-10 pb-14 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:gap-14 lg:pb-24")}
        style={{ paddingTop: `calc(${LANDING_NAV_BLOCK} + 2.5rem)` }}
      >
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-[#ffdc90]/40 bg-[#ffdc90]/10 px-3.5 py-1.5 text-sm font-semibold text-[#ffdc90]">
            <span aria-hidden className="size-1.5 rounded-full bg-[#ffdc90]" />
            Offer for new regular customers
          </p>
          <h1 className="mt-5 text-[2.6rem] font-extrabold leading-[0.98] tracking-[-0.05em] min-[400px]:text-[3rem] sm:text-[clamp(3.25rem,6vw,4.25rem)] lg:text-[clamp(3.25rem,4.6vw,4.6rem)]">
            Book 2 hours.
            <span className="block text-[#ffdc90]">Get 1 hour free.</span>
          </h1>
          <p className="mt-5 max-w-lg text-pretty text-lg leading-8 text-white/90">
            House cleaning from {fromLabel}. Book at least 2 hours of weekly, fortnightly or monthly cleaning and
            your first visit runs an hour longer, on us.
          </p>
          <HourBar />
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <button
              className="inline-flex h-12 items-center justify-center rounded-full bg-[#ffdc90] px-7 text-sm font-bold text-[#311448] shadow-[0_14px_30px_-14px_rgba(255,220,144,0.9)] transition hover:bg-[#ffe7b0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#251237] lg:hidden"
              onClick={scrollToClaim}
              type="button"
            >
              Get my free hour
            </button>
            <BookLink
              className="inline-flex h-12 items-center justify-center rounded-full border border-white/40 px-7 text-sm font-semibold text-white transition hover:bg-white/10 lg:border-[#ffdc90] lg:bg-[#ffdc90] lg:font-bold lg:text-[#311448] lg:hover:bg-[#ffe7b0]"
              position="hero"
            />
          </div>
          <RatingChips google={google} trustpilot={trustpilot} />
        </div>
        <ClaimCard />
      </div>
    </section>
  );
}

function TrustCards() {
  return (
    <section aria-label="Why book with Mundoria" className="bg-[#fbf8ff] py-10 sm:py-14">
      <ul className={cn(PAGE_WIDTH, "grid gap-4 sm:grid-cols-3 sm:gap-5")}>
        {TRUST_POINTS.map((point) => (
          <li
            className="flex items-start gap-4 rounded-[1.5rem] border border-[#ebe2f6] bg-white p-5 shadow-[0_18px_40px_-28px_rgba(49,20,72,0.45)] sm:flex-col sm:gap-5 sm:p-7"
            key={point.title}
          >
            <span className="grid size-16 shrink-0 place-items-center rounded-2xl bg-[#f6f0fd] sm:size-[4.5rem]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img alt="" className="size-11 sm:size-12" height={48} src={point.icon} width={48} />
            </span>
            <span>
              <span className="block text-lg font-bold tracking-[-0.02em] text-[#311448]">{point.title}</span>
              <span className="mt-1.5 block text-[15px] leading-6 text-[#5a5470]">{point.body}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ReviewsBand({
  google,
  googleLoaded,
  ownReviews,
  trustpilot,
}: {
  google: GoogleData;
  googleLoaded: boolean;
  ownReviews: LandingReview[];
  trustpilot: TrustpilotData;
}) {

  const fromGoogle: LandingReview[] = (google?.reviews ?? []).map((review) => ({
    authorUrl: review.authorUrl,
    detail: review.relativeTime,
    id: `google-${review.id}`,
    name: review.author,
    photoUrl: review.photoUrl,
    quote: review.text,
    rating: review.rating,
    reviewUrl: review.reviewUrl,
    source: "google",
  }));
  const fromTrustpilot: LandingReview[] = (trustpilot?.reviews ?? []).map((review) => ({
    detail: new Date(review.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC", year: "numeric" }),
    id: `trustpilot-${review.id}`,
    name: review.name,
    quote: review.text,
    rating: review.rating,
    reviewUrl: review.url,
    source: "trustpilot",
    title: review.title,
  }));
  const fromBookings: LandingReview[] = ownReviews.map((review) => ({ ...review, source: "mundoria" }));

  // Alternate the sources, word for word and without filtering by stars.
  const reviews: LandingReview[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < Math.max(fromBookings.length, fromGoogle.length, fromTrustpilot.length); index += 1) {
    for (const review of [fromBookings[index], fromGoogle[index], fromTrustpilot[index]]) {
      if (!review || seen.has(review.id) || !review.quote?.trim()) continue;
      seen.add(review.id);
      reviews.push(review);
    }
  }

  // Each score stays with its own source; they are never blended.
  const rated = fromBookings.filter((review) => (review.rating ?? 0) > 0);
  const ownAverage = rated.length ? rated.reduce((sum, review) => sum + Number(review.rating), 0) / rated.length : null;
  const scores = [
    google && google.reviewCount > 0
      ? { href: google.listingUrl ?? GOOGLE_LISTING_URL, label: `${google.reviewCount} Google reviews`, mark: <GoogleMark className="size-5" />, score: google.rating }
      : null,
    trustpilot && trustpilot.reviewCount > 0
      ? { href: TRUSTPILOT_PROFILE_URL, label: `${trustpilot.reviewCount} Trustpilot reviews`, mark: <TrustpilotMark />, score: trustpilot.trustScore }
      : null,
    ownAverage != null
      ? { href: null, label: `${rated.length} verified booking${rated.length === 1 ? "" : "s"}`, mark: <BadgeCheck aria-hidden className="size-5 text-[#524096]" />, score: ownAverage }
      : null,
  ].filter((item): item is NonNullable<typeof item> => Boolean(item));

  return (
    <section aria-labelledby="free-hour-reviews" className="overflow-hidden bg-[#f6f0fd] py-16 sm:py-24" id="reviews">
      <div className={cn(PAGE_WIDTH, "flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between")}>
        <div className="max-w-xl">
          <h2 className="text-[2rem] font-extrabold leading-[1.05] tracking-[-0.04em] text-[#311448] sm:text-[2.6rem]" id="free-hour-reviews">
            What customers say after the clean
          </h2>
          <p className="mt-3 text-base leading-7 text-[#5a5470]">
            Reviews from Google, Trustpilot and completed Mundoria bookings, shown as written.
          </p>
        </div>
        {scores.length ? (
          <ul className="flex flex-wrap gap-3">
            {scores.map((item) => {
              const body = (
                <>
                  {item.mark}
                  <span className="flex flex-col leading-tight">
                    <span className="text-lg font-extrabold text-[#1c133b]">{item.score.toFixed(1)}</span>
                    <span className="text-xs text-[#5a5470]">{item.label}</span>
                  </span>
                </>
              );
              return (
                <li key={item.label}>
                  {item.href ? (
                    <a className="flex min-h-14 items-center gap-3 rounded-2xl bg-white px-4 py-2 shadow-sm ring-1 ring-[#e6dcf3] transition hover:ring-[#b892e6]" href={item.href} rel="noopener noreferrer" target="_blank">
                      {body}
                    </a>
                  ) : (
                    <span className="flex min-h-14 items-center gap-3 rounded-2xl bg-white px-4 py-2 shadow-sm ring-1 ring-[#e6dcf3]">{body}</span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>

      <div className="mx-auto mt-10 max-w-[90rem]">
        <ReviewsCarousel label="Customer reviews" loading={!googleLoaded} reviews={reviews} />
        {googleLoaded && !reviews.length ? (
          <p className={cn(PAGE_WIDTH, "text-[#5a5470]")}>
            Read our reviews on{" "}
            <a className="font-semibold text-[#5b2f86] underline" href={GOOGLE_LISTING_URL} rel="noopener noreferrer" target="_blank">Google</a> and{" "}
            <a className="font-semibold text-[#5b2f86] underline" href={TRUSTPILOT_PROFILE_URL} rel="noopener noreferrer" target="_blank">Trustpilot</a>.
          </p>
        ) : null}
      </div>
    </section>
  );
}

function OfferSteps() {
  return (
    <section aria-labelledby="free-hour-steps" className="bg-white py-16 sm:py-24">
      <div className={PAGE_WIDTH}>
        <h2 className="max-w-xl text-[2rem] font-extrabold leading-[1.05] tracking-[-0.04em] text-[#311448] sm:text-[2.6rem]" id="free-hour-steps">
          Three steps to your free hour
        </h2>
        <ol className="mt-10 grid gap-8 md:grid-cols-3 md:gap-6">
          {STEPS.map((step, index) => (
            <li className="relative border-t-2 border-[#311448] pt-6" key={step.title}>
              <div className="flex items-center justify-between">
                <span aria-hidden className="text-[3.5rem] font-extrabold leading-none tracking-[-0.06em] text-[#e6d8f8]">
                  {index + 1}
                </span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img alt="" className="size-14" height={56} src={step.icon} width={56} />
              </div>
              <h3 className="mt-3 text-xl font-bold tracking-[-0.02em] text-[#1c133b]">{step.title}</h3>
              <p className="mt-2 max-w-xs text-[15px] leading-7 text-[#5a5470]">{step.body}</p>
            </li>
          ))}
        </ol>
        <div className="mt-10 flex flex-wrap items-center gap-4">
          <BookLink
            className="inline-flex h-12 items-center justify-center rounded-full bg-[#311448] px-7 text-sm font-semibold text-white transition hover:bg-[#46205f]"
            position="steps"
          />
          <button className="text-sm font-semibold text-[#5b2f86] underline-offset-4 hover:underline" onClick={scrollToClaim} type="button">
            Get the code first
          </button>
        </div>
      </div>
    </section>
  );
}

function IncludedAndPrice({ fromLabel }: { fromLabel: string }) {
  return (
    <section aria-labelledby="free-hour-included" className="bg-[#fbf8ff] py-16 sm:py-24">
      <div className={cn(PAGE_WIDTH, "grid gap-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:gap-12")}>
        <div className="grid gap-8 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] sm:items-center">
          <div className="relative aspect-[4/5] overflow-hidden rounded-[1.75rem]">
            <Image alt="A cleaner in rubber gloves wiping down a table" className="object-cover" fill sizes="(min-width: 1024px) 26vw, (min-width: 640px) 40vw, 92vw" src={INCLUDED_IMAGE} />
          </div>
          <div>
            <h2 className="text-[1.85rem] font-extrabold leading-[1.08] tracking-[-0.04em] text-[#311448] sm:text-[2.2rem]" id="free-hour-included">
              What a regular clean covers
            </h2>
            <ul className="mt-6 space-y-3">
              {INCLUDED.map((item) => (
                <li className="flex gap-3 text-[15px] leading-6 text-[#2a2140]" key={item}>
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-[#311448]">
                    <Check aria-hidden className="size-3 text-[#ffdc90]" strokeWidth={3} />
                  </span>
                  {item}
                </li>
              ))}
            </ul>
            <p className="mt-5 text-sm leading-6 text-[#5a5470]">
              Your cleaner works through the rooms in the order you choose, within the hours you book.
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-[1.75rem] bg-[#311448] p-7 text-white sm:p-9">
          <div>
            <p className="text-sm font-semibold text-white/70">Regular house cleaning</p>
            <p className="mt-2 text-[3.25rem] font-extrabold leading-none tracking-[-0.05em] text-[#ffdc90]">{fromLabel}</p>
            <p className="mt-2 text-sm text-white/70">Starting rate. The price depends on the size of your home.</p>
            <ul className="mt-7 space-y-3 text-[15px] leading-6 text-white/90">
              <li className="flex gap-3"><Check aria-hidden className="mt-1 size-4 shrink-0 text-[#ffdc90]" />Weekly, fortnightly or monthly visits</li>
              <li className="flex gap-3"><Check aria-hidden className="mt-1 size-4 shrink-0 text-[#ffdc90]" />The full price is shown before you book</li>
              <li className="flex gap-3"><Check aria-hidden className="mt-1 size-4 shrink-0 text-[#ffdc90]" />Add cleaning products or equipment if you need them</li>
              <li className="flex gap-3"><Check aria-hidden className="mt-1 size-4 shrink-0 text-[#ffdc90]" />An extra hour free on your first visit</li>
            </ul>
          </div>
          <BookLink
            className="mt-9 inline-flex h-12 items-center justify-center rounded-full bg-[#ffdc90] px-7 text-sm font-bold text-[#311448] transition hover:bg-[#ffe7b0]"
            label="See my price"
            position="price"
          />
        </div>
      </div>
    </section>
  );
}

function OfferFaq() {
  return (
    <section aria-labelledby="free-hour-faq" className="bg-white py-16 sm:py-24">
      <div className={cn(PAGE_WIDTH, "grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]")}>
        <div>
          <h2 className="text-[2rem] font-extrabold leading-[1.05] tracking-[-0.04em] text-[#311448] sm:text-[2.6rem]" id="free-hour-faq">
            About the offer
          </h2>
          <p className="mt-3 max-w-sm text-base leading-7 text-[#5a5470]">
            More questions?{" "}
            <Link className="font-semibold text-[#5b2f86] underline-offset-2 hover:underline" href="/faq">
              Read the full FAQ
            </Link>
            .
          </p>
        </div>
        <div className="divide-y divide-[#ece4f6] border-y border-[#ece4f6]">
          {FAQS.map((item) => (
            <details className="group" key={item.question}>
              <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-4 text-left text-lg font-semibold text-[#1c133b] marker:hidden [&::-webkit-details-marker]:hidden">
                {item.question}
                <ChevronDown aria-hidden className="size-5 shrink-0 text-[#5b2f86] transition-transform duration-200 group-open:rotate-180" />
              </summary>
              <p className="max-w-2xl pb-5 text-[15px] leading-7 text-[#5a5470]">{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function ClosingBand() {
  return (
    <section className="bg-[#251237] py-16 text-white sm:py-20" id="free-hour-close">
      <div className={cn(PAGE_WIDTH, "grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:items-center")}>
        <div>
          <h2 className="text-[2.1rem] font-extrabold leading-[1.02] tracking-[-0.045em] sm:text-[3rem]">
            Your first clean, an hour longer.
          </h2>
          <p className="mt-4 max-w-lg text-base leading-7 text-white/80">
            Book at least {FIRST_VISIT_OFFER_MIN_HOURS} hours of regular cleaning and enter the code at checkout.
          </p>
          <p className="mt-3 max-w-lg text-sm leading-6 text-white/60">{FREE_HOUR_TERMS}</p>
        </div>
        <div className="space-y-4">
          <FreeHourCode tone="dark" />
          <BookLink
            className="inline-flex h-12 w-full items-center justify-center rounded-full bg-[#ffdc90] px-7 text-sm font-bold text-[#311448] transition hover:bg-[#ffe7b0]"
            position="closing"
          />
        </div>
      </div>
    </section>
  );
}

/** Phone-only bar that keeps the offer one tap away between the form and the closing band. */
function MobileClaimBar() {
  const [mounted, setMounted] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [claimVisible, setClaimVisible] = useState(true);
  const [closeVisible, setCloseVisible] = useState(false);

  useEffect(() => {
    setMounted(true);
    const query = window.matchMedia("(max-width: 767px)");
    const sync = () => setMobile(query.matches);
    sync();
    query.addEventListener("change", sync);

    const claim = document.getElementById(CLAIM_ID);
    const close = document.getElementById("free-hour-close");
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === claim) setClaimVisible(entry.isIntersecting || entry.boundingClientRect.top > 0);
        if (entry.target === close) setCloseVisible(entry.isIntersecting);
      }
    });
    if (claim) observer.observe(claim);
    if (close) observer.observe(close);
    return () => {
      query.removeEventListener("change", sync);
      observer.disconnect();
    };
  }, []);

  if (!mounted || !mobile) return null;
  const show = !claimVisible && !closeVisible;

  return createPortal(
    <div
      aria-hidden={!show}
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 border-t border-[#e4daf5] bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-10px_32px_rgba(28,19,59,0.12)] backdrop-blur transition-transform duration-300 print:hidden",
        show ? "translate-y-0" : "pointer-events-none translate-y-full",
      )}
    >
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-sm leading-tight text-[#311448]">
          <span className="block font-bold">1 hour free</span>
          <span className="text-xs text-[#5a5470]">Code {FREE_HOUR_PROMO_CODE}</span>
        </p>
        <button
          className="inline-flex h-11 shrink-0 items-center justify-center rounded-full bg-[#311448] px-5 text-sm font-semibold text-white"
          onClick={scrollToClaim}
          tabIndex={show ? undefined : -1}
          type="button"
        >
          Get my free hour
        </button>
      </div>
    </div>,
    document.body,
  );
}

/** Ads landing page for the free-hour offer on a first regular clean. */
export function FreeHourLanding({ fromLabel, reviews }: { fromLabel: string; reviews: LandingReview[] }) {
  const { data: google, loaded: googleLoaded } = useGoogleReviews();
  const trustpilot = useTrustpilotReviews();

  return (
    <div className="relative" style={{ marginTop: `calc(-1 * ${LANDING_NAV_BLOCK})` }}>
      <Hero fromLabel={fromLabel} google={google} trustpilot={trustpilot} />
      <TrustCards />
      <ReviewsBand google={google} googleLoaded={googleLoaded} ownReviews={reviews} trustpilot={trustpilot} />
      <OfferSteps />
      <IncludedAndPrice fromLabel={fromLabel} />
      <OfferFaq />
      <ClosingBand />
      <MobileClaimBar />
    </div>
  );
}
