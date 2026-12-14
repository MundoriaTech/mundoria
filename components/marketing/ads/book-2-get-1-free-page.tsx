"use client";

import { LazyImage as Image } from "@/components/shared/lazy-image";
import { ArrowUpRight, BadgeCheck, Check, Copy, CreditCard, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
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
const BOOK_HREF = "/booking/new?category=residential";
const FORM_ID = "callback-lead-form";
const MOBILE_MAX = "(max-width: 767px)";
const GOOGLE_PROMO_REVIEWS_URL = "https://www.google.com/maps/place/Mundoria/@52.4908601,-2.0131076,17z/data=!4m8!3m7!1s0x48709706e769fe5d:0x5825970dacb515af!8m2!3d52.4908602!4d-2.0082367!9m1!1b1!16s%2Fg%2F11p2k70ys0";
const TRUSTPILOT_ALL_REVIEWS_URL = "https://www.trustpilot.com/review/mundoria.co.uk#reviews:~:text=All%20reviews";
const REVIEW_LINK_CLASS = "inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[#e4daf5] px-2.5 text-xs font-semibold text-[#302259] transition hover:border-[#524096] hover:bg-[#f5effc] sm:px-3 sm:text-sm";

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
    "Book at least 2 hours of weekly, fortnightly or monthly house cleaning and get an extra hour free on your first visit.",
  ],
  item: "book-2-get-1-free",
  source: "book-2-get-1-free",
  thanks:
    "When you book regular house cleaning with this email or phone, we’ll apply the free hour automatically to an eligible first visit. You can also use the code above at checkout.",
  title: "Book 2 hours. Get 1 hour FREE.",
};

export function Book2Get1FreePage() {
  return (
    <CallbackOfferPage
      copy={BOOK_2_GET_1_FREE}
      offerDetails={<FreeHourOfferDetails />}
    />
  );
}

function FreeHourOfferDetails() {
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
    <section aria-label="Claim the free hour" className="relative z-10 mx-auto -mt-4 w-full max-w-6xl px-4 sm:-mt-6 sm:px-8 lg:px-12">
      <div className="rounded-2xl border border-[#e4daf5] bg-white shadow-[0_12px_34px_rgba(49,44,121,0.10)]">
        <div className="grid gap-3 p-3.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end sm:gap-5 sm:px-6 sm:py-4">
          <div>
            <label className="block text-sm font-semibold text-[#1c133b]" htmlFor="free-hour-code">
              Copy this code to use at checkout
            </label>
            <div className="mt-1.5 flex max-w-sm gap-2">
              <Input
                className="h-11 min-w-0 flex-1 border-dashed border-[#524096] bg-[#faf8ff] text-base font-bold tracking-widest text-[#1c133b]"
                id="free-hour-code"
                readOnly
                ref={codeField}
                value={FREE_HOUR_PROMO_CODE}
              />
              <button
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#524096] px-3 text-xs font-semibold text-[#524096] transition hover:bg-[#f1ebfb] sm:px-4 sm:text-sm"
                onClick={() => void copyCode()}
                type="button"
              >
                {copyStatus === "copied" ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
                {copyStatus === "copied" ? "Copied" : "Copy code"}
              </button>
            </div>
            <p aria-live="polite" className={copyStatus === "manual" ? "mt-1 text-xs text-[#524096]" : "sr-only"}>
              {copyStatus === "copied" ? "Code copied. Paste it at checkout." : null}
              {copyStatus === "manual" ? "The code is selected. Copy it to use at checkout." : null}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <CrmLink
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#1c133b] px-2 text-center text-xs font-semibold text-white transition hover:bg-[#312c79] sm:px-5 sm:text-sm"
              crmEvent="booking_cta_click"
              crmPayload={{ action: "Book your clean", item: BOOK_2_GET_1_FREE.item }}
              href={BOOK_HREF}
            >
              Book your clean
            </CrmLink>
            <a className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#e4daf5] px-2 text-center text-xs font-semibold text-[#524096] transition hover:bg-[#f5effc] sm:px-4 sm:text-sm" href="#callback">
              Request a callback
            </a>
          </div>
        </div>
        <div className="grid gap-2.5 border-t border-[#eee7f6] px-3.5 py-3 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-x-5 sm:px-6">
          <ul className="grid grid-cols-3 gap-1.5 text-xs font-semibold leading-tight text-[#302259] sm:flex sm:flex-wrap sm:gap-x-4 sm:gap-y-2 sm:text-sm">
            {[
              { title: "Pay after your clean", icon: CreditCard },
              { title: "Trusted, experienced cleaners", icon: BadgeCheck },
              { title: "All cleaners DBS checked", icon: ShieldCheck },
            ].map(({ title, icon: Icon }) => (
              <li className="flex flex-col items-center gap-1 text-center sm:flex-row sm:gap-1.5 sm:text-left" key={title}>
                <Icon aria-hidden className="size-4 shrink-0 text-[#524096]" />
                {title}
              </li>
            ))}
          </ul>
          <div aria-label="Customer reviews" className="grid grid-cols-2 gap-1.5 sm:flex" role="group">
            <a className={REVIEW_LINK_CLASS} href={GOOGLE_PROMO_REVIEWS_URL} rel="noopener noreferrer" target="_blank">
              <GoogleMark className="size-4 shrink-0" />
              Google reviews
              <ArrowUpRight aria-hidden className="ml-auto size-3 shrink-0" />
            </a>
            <a className={REVIEW_LINK_CLASS} href={TRUSTPILOT_ALL_REVIEWS_URL} rel="noopener noreferrer" target="_blank">
              Trustpilot reviews
              <ArrowUpRight aria-hidden className="ml-auto size-3 shrink-0" />
            </a>
          </div>
          <p className="text-xs leading-relaxed text-[#5a5470] sm:col-span-2">
            A temporary card hold may appear before the visit. The setup fee and any products or equipment you add are charged separately from cleaning time.
          </p>
        </div>
      </div>
    </section>
  );
}

/** Ads landing page with a callback form that unlocks an offer. */
export function CallbackOfferPage({ copy, offerDetails }: { copy: CallbackOfferCopy; offerDetails?: ReactNode }) {
  const compactOffer = Boolean(offerDetails);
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
          className={cn(
            "relative mx-auto flex w-full max-w-6xl flex-col justify-end px-4 sm:px-8 lg:px-12",
            compactOffer ? "pb-8 sm:min-h-[16rem] sm:pb-12" : "min-h-[18rem] pb-10 sm:min-h-[20rem] sm:pb-12",
          )}
          style={{ paddingTop: `calc(${LANDING_NAV_BLOCK} + ${compactOffer ? "1.25rem" : "2.5rem"})` }}
        >
          {!compactOffer ? <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#e8bcac]">
            Limited offer
          </p> : null}
          <h1 className={cn("max-w-2xl text-balance text-[2rem] font-semibold leading-[1.05] tracking-[-0.04em] text-white min-[400px]:text-[2.35rem] sm:text-5xl", !compactOffer && "mt-3")}>
            {copy.title}
          </h1>
          {copy.intro.map((line, index) => (
            <p
              className={cn(
                "max-w-xl text-pretty text-[15px] leading-6 sm:text-base sm:leading-7",
                index === 0 ? "text-white/90" : "text-white/85",
                compactOffer ? (index === 0 ? "mt-2.5" : "mt-1.5") : (index === 0 ? "mt-4" : "mt-3"),
              )}
              key={line}
            >
              {line}
            </p>
          ))}
        </div>
      </section>

      {offerDetails}
      <section className={cn("relative px-4 sm:px-8 lg:px-12", compactOffer ? "py-7 sm:py-10" : "py-12 sm:py-14")}>
        <div className="mx-auto w-full max-w-xl">
          <div
            className="scroll-mt-24 rounded-[1.75rem] border border-[#e4daf5] bg-white p-6 shadow-[0_16px_40px_rgba(49,44,121,0.08)] sm:p-8"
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
              <form className="space-y-4" id={FORM_ID} onSubmit={onSubmit}>
                <div>
                  <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#1c133b]">
                    Not ready to book online?
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-[#5a5470]">
                    Prefer to speak to someone first? Leave your number and the
                    Mundoria team can help you arrange your clean.
                  </p>
                </div>

                <FormField htmlFor="callback-full-name" label="Full name">
                  <Input
                    autoComplete="name"
                    id="callback-full-name"
                    name="fullName"
                    onChange={(event) => setFullName(event.target.value)}
                    placeholder=" "
                    required
                    value={fullName}
                  />
                </FormField>

                <AuthPhoneField
                  htmlFor="callback-phone"
                  label="Phone number"
                  nationalNumber={nationalNumber}
                  onNationalNumberChange={setNationalNumber}
                  required
                />

                <FormField htmlFor="callback-email" label="Email address">
                  <Input
                    autoComplete="email"
                    id="callback-email"
                    name="email"
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder=" "
                    required
                    type="email"
                    value={email}
                  />
                </FormField>

                <fieldset className="space-y-3">
                  <legend className="text-sm font-medium text-[#1c133b]">
                    Can we call you in the next 10 minutes?
                  </legend>
                  <div className="grid grid-cols-2 gap-3">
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
                            selected
                              ? "border-[#1c133b] bg-[#1c133b] text-white"
                              : "border-[#e4daf5] bg-[#faf8ff] text-[#312c79] hover:border-[#1c133b]/40",
                          )}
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
                  className={cn("h-12 w-full items-center justify-center rounded-full bg-[#1c133b] px-6 text-sm font-semibold text-white transition hover:bg-[#1c133b]/90 disabled:cursor-not-allowed disabled:opacity-60", compactOffer ? "inline-flex" : "hidden md:inline-flex")}
                  disabled={submitting}
                  type="submit"
                >
                  {submitting ? "Sending..." : "Request a callback"}
                </button>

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
              </form>
            )}
          </div>
        </div>
        {!submitted && !compactOffer ? (
          <div aria-hidden className="h-[4.75rem] md:hidden" />
        ) : null}
      </section>

      {!submitted && !compactOffer && mounted && mobile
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
