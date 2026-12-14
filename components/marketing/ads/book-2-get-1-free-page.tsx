"use client";

import { LazyImage as Image } from "@/components/shared/lazy-image";
import { ArrowUpRight, BadgeCheck, Check, Copy, CreditCard, ShieldCheck, Star } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, type ComponentProps, type FormEvent } from "react";
import { createPortal } from "react-dom";

import { CrmLink } from "@/components/analytics/crm-link";
import { AuthPhoneField } from "@/components/auth/auth-phone-field";
import { FormField } from "@/components/auth/form-field";
import { GoogleMark } from "@/components/marketing/google-reviews-drawer";
import { LANDING_NAV_BLOCK } from "@/components/marketing/landing/nav-metrics";
import { FieldError } from "@/components/shared/action-error";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { getAttribution } from "@/lib/analytics/attribution";
import { FREE_HOUR_PROMO_CODE } from "@/lib/bookings/first-visit-offer";

const HERO_IMAGE = "/images/marketing/landing/residential-hero.jpg";
const FREE_HOUR_HERO_IMAGE = "/images/marketing/free-hour-living-room.webp";
const BOOK_HREF = "/booking/new?category=residential";
const FORM_ID = "callback-lead-form";
const MOBILE_MAX = "(max-width: 767px)";
const GOOGLE_PROMO_REVIEWS_URL = "https://www.google.com/maps/place/Mundoria/@52.4908601,-2.0131076,17z/data=!4m8!3m7!1s0x48709706e769fe5d:0x5825970dacb515af!8m2!3d52.4908602!4d-2.0082367!9m1!1b1!16s%2Fg%2F11p2k70ys0";
const TRUSTPILOT_ALL_REVIEWS_URL = "https://www.trustpilot.com/review/mundoria.co.uk#reviews:~:text=All%20reviews";
const REVIEW_LINK_CLASS = "inline-flex min-h-11 items-center justify-center gap-1.5 px-2 text-xs font-semibold text-[#302259] transition hover:bg-[#f1ebfb] hover:underline sm:gap-2 sm:text-sm";
const FREE_HOUR_TRUST_POINTS = [
  { title: "Pay after your clean", icon: CreditCard },
  { title: "Trusted, experienced cleaners", icon: BadgeCheck },
  { title: "All cleaners DBS checked", icon: ShieldCheck },
];

export type CallbackOfferCopy = {
  /** Shown under the headline. */
  intro: string[];
  /** Ads/CRM item name for click tracking. */
  item: string;
  /** callback_leads.source; also decides which offer is unlocked. */
  source: string;
  thanks: string;
  title: string;
};

const BOOK_2_GET_1_FREE: CallbackOfferCopy = {
  intro: [
    "House cleaning from £17.50 an hour.",
    "Book at least 2 hours of weekly, fortnightly or monthly cleaning to get an extra hour on your first visit.",
  ],
  item: "book-2-get-1-free",
  source: "book-2-get-1-free",
  thanks:
    "When you book regular house cleaning with this email or phone, we’ll apply the free hour automatically to an eligible first visit. You can also copy the code here to use at checkout.",
  title: "Book 2 hours. Get 1 hour FREE.",
};

export function Book2Get1FreePage() {
  return <CallbackOfferPage copy={BOOK_2_GET_1_FREE} freeHour />;
}

function FreeHourReviews() {
  return (
    <nav aria-label="Our reviews" className="mt-4 grid w-full max-w-md grid-cols-[auto_1fr_1fr] divide-x divide-[#e4daf5] rounded-xl bg-white/95 shadow-sm">
      <p className="flex items-center justify-center px-2.5 text-xs font-semibold text-[#1c133b] sm:px-4 sm:text-sm">
        Our reviews
      </p>
      <a aria-label="Google reviews" className={cn(REVIEW_LINK_CLASS, "focus-visible:z-10")} href={GOOGLE_PROMO_REVIEWS_URL} rel="noopener noreferrer" target="_blank">
        <GoogleMark className="size-4 shrink-0" />
        Google
        <ArrowUpRight aria-hidden className="size-3 shrink-0" />
      </a>
      <a aria-label="Trustpilot reviews" className={cn(REVIEW_LINK_CLASS, "rounded-r-xl")} href={TRUSTPILOT_ALL_REVIEWS_URL} rel="noopener noreferrer" target="_blank">
        <Star aria-hidden className="size-4 shrink-0 fill-[#00775c] text-[#00775c]" />
        Trustpilot
        <ArrowUpRight aria-hidden className="size-3 shrink-0" />
      </a>
    </nav>
  );
}

function FreeHourTrustStrip() {
  return (
    <div className="border-b border-[#eadff4] bg-[#f1e9f8]">
      <ul className="mx-auto grid max-w-5xl grid-cols-3 divide-x divide-[#ddceeb] px-3 py-2.5 text-xs font-semibold leading-tight text-[#302259] sm:px-8 sm:text-sm">
        {FREE_HOUR_TRUST_POINTS.map(({ title, icon: Icon }) => (
          <li className="flex flex-col items-center justify-center gap-1.5 px-1.5 text-center sm:flex-row sm:gap-2.5 sm:px-3 sm:text-left" key={title}>
            <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-[#e7d8f6] sm:size-8">
              <Icon aria-hidden className="size-4 text-[#524096] sm:size-5" />
            </span>
            {title}
          </li>
        ))}
      </ul>
    </div>
  );
}

function FreeHourCode({
  className,
  showBookingLink = false,
}: {
  className?: string;
  showBookingLink?: boolean;
}) {
  const codeId = useId();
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
    <div className={cn("rounded-2xl border border-[#d8c5f2] bg-[#f5effc] px-3 py-2.5 sm:px-4", className)}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 md:flex md:gap-4">
        <label className="col-span-2 text-sm font-semibold text-[#38235c] md:order-2" htmlFor={codeId}>
          Copy this code to use at checkout
        </label>
        <Input
          className="auth-inset-input h-11 border-0 bg-transparent px-0 text-xl font-extrabold tracking-widest text-[#281448] focus-visible:bg-transparent md:w-32 md:rounded-none md:border-r md:border-[#d8c5f2] md:text-2xl"
          id={codeId}
          readOnly
          ref={codeField}
          value={FREE_HOUR_PROMO_CODE}
        />
        <button
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#7054a5] bg-white px-3 text-sm font-semibold text-[#4d3280] transition hover:bg-[#faf7ff] md:order-3"
          onClick={() => void copyCode()}
          type="button"
        >
          {copyStatus === "copied" ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
          {copyStatus === "copied" ? "Copied" : "Copy code"}
        </button>
        {showBookingLink ? (
          <CrmLink
            className="col-span-2 mt-1 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-[#422365] px-4 text-sm font-semibold text-white transition hover:bg-[#562f7e] md:order-4 md:ml-auto md:mt-0"
            crmEvent="booking_cta_click"
            crmPayload={{ action: "Book your clean", item: BOOK_2_GET_1_FREE.item }}
            href={BOOK_HREF}
          >
            Book your clean
            <ArrowUpRight aria-hidden className="size-4" />
          </CrmLink>
        ) : null}
      </div>
      <p aria-live="polite" className={copyStatus === "manual" ? "mt-1 text-xs text-[#524096]" : "sr-only"}>
        {copyStatus === "copied" ? "Code copied. Paste it at checkout." : null}
        {copyStatus === "manual" ? "The code is selected. Copy it to use at checkout." : null}
      </p>
    </div>
  );
}

function FreeHourHero() {
  return (
    <section className="relative isolate overflow-hidden bg-[#302044]">
      <Image
        alt=""
        className="object-cover object-[65%_53%] sm:object-[center_55%]"
        fill
        priority
        sizes="100vw"
        src={FREE_HOUR_HERO_IMAGE}
      />
      <div aria-hidden className="absolute inset-0 bg-[linear-gradient(90deg,#251237_0%,#35194de8_38%,#2c174e88_100%)] md:bg-[linear-gradient(90deg,#251237_0%,#34164ee8_32%,#2c174e88_55%,#321b4100_82%)]" />
      <div
        className="relative mx-auto max-w-6xl px-4 pb-3 sm:px-8 lg:px-12"
        style={{ paddingTop: `calc(${LANDING_NAV_BLOCK} + 0.9rem)` }}
      >
        <h1 className="text-[2rem] font-extrabold leading-[1.04] tracking-[-0.04em] text-white min-[400px]:text-[2.35rem] sm:text-[2.65rem] lg:text-5xl">
          Book 2 hours.{" "}
          <span className="block text-[#ffdc90]">Get 1 hour FREE.</span>
        </h1>
        {BOOK_2_GET_1_FREE.intro.map((line, index) => (
          <p
            className={cn(
              "max-w-md text-pretty text-white",
              index === 0 ? "mt-2 text-[15px] font-semibold sm:text-base" : "mt-1 text-sm leading-snug text-white/90 sm:text-[15px]",
            )}
            key={line}
          >
            {line}
          </p>
        ))}
        <FreeHourReviews />
      </div>
    </section>
  );
}

function CallbackContactField({
  label,
  stackedLabel,
  ...input
}: ComponentProps<typeof Input> & { id: string; label: string; stackedLabel: boolean }) {
  if (stackedLabel) {
    return (
      <label className="block min-w-0 space-y-1.5 text-sm font-medium text-[#1c133b]" htmlFor={input.id}>
        <span className="block">{label}</span>
        <Input {...input} className="auth-inset-input rounded-xl border-[#e4e0eb] !bg-[#f6f5f8] font-normal" />
      </label>
    );
  }

  return (
    <FormField htmlFor={input.id} label={label}>
      <Input {...input} placeholder=" " />
    </FormField>
  );
}

/** Ads landing page with a callback form that unlocks an offer. */
export function CallbackOfferPage({ copy, freeHour = false }: { copy: CallbackOfferCopy; freeHour?: boolean }) {
  const searchParams = useSearchParams();
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [nationalNumber, setNationalNumber] = useState("");
  const [email, setEmail] = useState("");
  const [availableIn10Min, setAvailableIn10Min] = useState<boolean | null>(
    null,
  );
  const [mounted, setMounted] = useState(false);
  const [mobile, setMobile] = useState(false);

  useEffect(() => {
    setMounted(true);
    const mq = window.matchMedia(MOBILE_MAX);
    const sync = () => setMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (availableIn10Min === null) {
      setError("Tell us if you can take a call in the next 10 minutes.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/callback-leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          availableIn10Min,
          email,
          fullName,
          phone: nationalNumber,
          source: copy.source,
          attribution: getAttribution(),
          utmCampaign: searchParams.get("utm_campaign") ?? getAttribution().utm_campaign ?? null,
          utmMedium: searchParams.get("utm_medium") ?? getAttribution().utm_medium ?? null,
          utmSource: searchParams.get("utm_source") ?? getAttribution().utm_source ?? null,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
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
      className="relative overflow-hidden bg-[#faf8ff]"
      style={{ marginTop: `calc(-1 * ${LANDING_NAV_BLOCK})` }}
    >
      {freeHour ? <FreeHourHero /> : (
        <section className="relative isolate overflow-hidden">
          <div className="absolute inset-0">
            <Image
              alt=""
              aria-hidden
              className="object-cover object-[center_35%]"
              fill
              priority
              sizes="100vw"
              src={HERO_IMAGE}
            />
            <div
              aria-hidden
              className="absolute inset-0 bg-gradient-to-b from-[#1c133b]/75 via-[#1c133b]/55 to-[#1c133b]/85"
            />
          </div>

          <div
            className="relative mx-auto flex min-h-[18rem] w-full max-w-6xl flex-col justify-end px-4 pb-10 sm:min-h-[20rem] sm:px-8 sm:pb-12 lg:px-12"
            style={{ paddingTop: `calc(${LANDING_NAV_BLOCK} + 2.5rem)` }}
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#e8bcac]">
              Limited offer
            </p>
            <h1 className="mt-3 max-w-2xl text-balance text-[2rem] font-semibold leading-[1.05] tracking-[-0.04em] text-white min-[400px]:text-[2.35rem] sm:text-5xl">
              {copy.title}
            </h1>
            {copy.intro.map((line, index) => (
              <p
                className={cn(
                  "max-w-xl text-pretty text-[15px] leading-6 sm:text-base sm:leading-7",
                  index === 0 ? "mt-4 text-white/90" : "mt-3 text-white/85",
                )}
                key={line}
              >
                {line}
              </p>
            ))}
          </div>
        </section>
      )}

      {freeHour ? <FreeHourTrustStrip /> : null}
      <section className={cn("relative px-4 sm:px-8 lg:px-12", freeHour ? "bg-gradient-to-b from-[#f1e9f8] to-[#faf8ff] pb-8 pt-3 sm:pb-10 sm:pt-4" : "py-12 sm:py-14")}>
        <div className={cn("mx-auto w-full", freeHour ? "max-w-4xl" : "max-w-xl")}>
          <div
            className={cn(
              "scroll-mt-24 rounded-[1.75rem] border border-[#e4daf5] bg-white shadow-[0_16px_40px_rgba(49,44,121,0.08)]",
              freeHour ? "p-4 sm:px-7 sm:py-5" : "p-6 sm:p-8",
            )}
            id="callback"
          >
            {submitted ? (
              <div className="space-y-6">
                <h2 className="text-[1.65rem] font-semibold tracking-[-0.03em] text-[#1c133b]">
                  Thank you for your interest
                </h2>
                <p className="text-[15px] leading-7 text-[#5a5470]">
                  We&apos;ve received your details. A member of our team will be
                  in touch shortly.
                </p>
                <p className="text-[15px] leading-7 text-[#5a5470]">
                  {copy.thanks}
                </p>
                {freeHour ? <FreeHourCode /> : null}
                <p className="text-[15px] leading-7 text-[#5a5470]">
                  Want to get started right away?{" "}
                  <CrmLink
                    className="font-semibold text-[#6a45b8] underline-offset-2 hover:underline"
                    crmEvent="booking_cta_click"
                    crmPayload={{
                      action: "Book your clean",
                      item: copy.item,
                    }}
                    href={BOOK_HREF}
                  >
                    Book your clean
                  </CrmLink>
                </p>
              </div>
            ) : (
              <form className={freeHour ? "space-y-3" : "space-y-4"} id={FORM_ID} onSubmit={onSubmit}>
                <div>
                  <h2 className={cn(
                    "text-xl font-semibold tracking-[-0.02em] text-[#1c133b]",
                    freeHour && "font-bold sm:text-2xl",
                  )}>
                    {freeHour ? "Get your free cleaning hour" : "Not ready to book online?"}
                  </h2>
                  {!freeHour ? (
                    <p className="mt-2 text-sm leading-6 text-[#5a5470]">
                      Prefer to speak to someone first? Leave your number and the
                      Mundoria team can help you arrange your clean.
                    </p>
                  ) : null}
                </div>

                {freeHour ? (
                  <FreeHourCode className="md:hidden" showBookingLink />
                ) : null}

                {freeHour ? (
                  <p className="text-sm text-[#5a5470]">Prefer help booking? Leave your details and we’ll call you.</p>
                ) : null}

                <div className={cn("space-y-4", freeHour && "space-y-3 md:grid md:grid-cols-3 md:gap-3 md:space-y-0")}>
                  <CallbackContactField
                    autoComplete="name"
                    id="callback-full-name"
                    label="Full name"
                    name="fullName"
                    onChange={(event) => setFullName(event.target.value)}
                    required
                    stackedLabel={freeHour}
                    value={fullName}
                  />

                  <AuthPhoneField
                    htmlFor="callback-phone"
                    label="Phone number"
                    nationalNumber={nationalNumber}
                    onNationalNumberChange={setNationalNumber}
                    required
                  />

                  <CallbackContactField
                    autoComplete="email"
                    id="callback-email"
                    label="Email address"
                    name="email"
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    stackedLabel={freeHour}
                    type="email"
                    value={email}
                  />
                </div>

                {freeHour ? <FreeHourCode className="hidden md:block" showBookingLink /> : null}

                <fieldset className={freeHour ? "space-y-1.5" : "space-y-3"}>
                  <legend className="text-sm font-medium text-[#1c133b]">
                    Can we call you in the next 10 minutes?
                  </legend>
                  <div className={cn("grid grid-cols-2 gap-3", freeHour && "max-w-64 gap-2")}>
                    {(
                      [
                        { label: "Yes", value: true },
                        { label: "No", value: false },
                      ] as const
                    ).map((option) => {
                      const selected = availableIn10Min === option.value;
                      return (
                        <button
                          className={cn(
                            "h-11 rounded-full border text-sm font-semibold transition",
                            freeHour && "md:h-9",
                            selected
                              ? "border-[#1c133b] bg-[#1c133b] text-white"
                              : "border-[#e4daf5] bg-[#faf8ff] text-[#312c79] hover:border-[#1c133b]/40",
                          )}
                          aria-pressed={selected}
                          key={option.label}
                          onClick={() => setAvailableIn10Min(option.value)}
                          type="button"
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                <p className="text-[12.5px] leading-5 text-[#6b6580]">
                  You can unsubscribe at any time. Please review our{" "}
                  <Link
                    className="font-semibold text-[#6a45b8] underline-offset-2 hover:underline"
                    href="/privacy"
                  >
                    Privacy Policy
                  </Link>{" "}
                  for more details.
                </p>

                {error ? <FieldError message={error} /> : null}

                <button
                  className={cn("h-12 w-full items-center justify-center rounded-full bg-[#1c133b] px-6 text-sm font-semibold text-white transition hover:bg-[#1c133b]/90 disabled:cursor-not-allowed disabled:opacity-60", freeHour ? "inline-flex" : "hidden md:inline-flex")}
                  disabled={submitting}
                  type="submit"
                >
                  {submitting ? "Sending..." : "Request a callback"}
                </button>

                {!freeHour ? (
                  <p className="text-center text-sm leading-6 text-[#5a5470]">
                    Ready to book?{" "}
                    <CrmLink
                      className="font-semibold text-[#6a45b8] underline-offset-2 hover:underline"
                      crmEvent="booking_cta_click"
                      crmPayload={{
                        action: "Book your clean",
                        item: copy.item,
                      }}
                      href={BOOK_HREF}
                    >
                      Book your clean
                    </CrmLink>
                  </p>
                ) : null}
              </form>
            )}
          </div>
          {freeHour ? (
            <p className="mx-auto mt-3 max-w-3xl text-center text-xs leading-relaxed text-[#5a5470]">
              The free hour covers cleaning time. The setup fee and any products or equipment you add are charged separately. A temporary card hold may appear before your visit.
            </p>
          ) : null}
        </div>
        {!submitted && !freeHour ? (
          <div aria-hidden className="h-[4.75rem] md:hidden" />
        ) : null}
      </section>

      {!submitted && !freeHour && mounted && mobile
        ? createPortal(
            <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 print:hidden">
              <div className="pointer-events-auto rounded-t-[1.5rem] border border-b-0 border-[#e4daf5] bg-white px-4 pb-[max(0.85rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-10px_32px_rgba(28,19,59,0.12)]">
                <div className="mx-auto max-w-xl">
                  <button
                    className="inline-flex h-12 w-full items-center justify-center rounded-full bg-[#1c133b] px-6 text-sm font-semibold text-white transition hover:bg-[#1c133b]/90 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={submitting}
                    form={FORM_ID}
                    type="submit"
                  >
                    {submitting ? "Sending..." : "Request a callback"}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
