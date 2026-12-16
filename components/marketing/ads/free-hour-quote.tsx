"use client";

import { Check, Copy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { AddressForm } from "@/components/customer/address-manager";
import { trackCrmEvent } from "@/lib/analytics/crm-events";
import { FREE_HOUR_PROMO_CODE } from "@/lib/bookings/first-visit-offer";
import { addressHasStreet } from "@/lib/customer/address-completeness";
import { saveQuoteAddress } from "@/lib/customer/quote-address";
import { normalizeUkPostcode } from "@/lib/customer/uk-postcode";
import { getGeoapifyApiKey } from "@/lib/maps/geoapify";
import type { Address } from "@/types/customer";

export function FreeHourQuote() {
  const router = useRouter();
  const mapsKey = getGeoapifyApiKey();
  const [address, setAddress] = useState<Address | null>(null);
  const [error, setError] = useState(false);

  function startQuote() {
    const params = new URLSearchParams({ service: "regular", returnTo: "/book-2-get-1-free" });
    if (mapsKey) {
      const postcode = normalizeUkPostcode(address?.postcode);
      if (!address || !postcode || !addressHasStreet(address)) {
        setError(true);
        return;
      }
      saveQuoteAddress(address);
      params.set("postcode", postcode);
      params.set("quoteAddress", "1");
    }
    trackCrmEvent("booking_cta_click", { action: "Get a quote", item: "book-2-get-1-free" });
    router.push(`/booking/new?${params}`);
  }

  return (
    <div className="mt-4 scroll-mt-28 sm:mt-5" id="get-a-quote">
      <div className="grid max-w-[34rem] gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <div className="min-w-0">
          {mapsKey ? (
            <div className="text-[#1c133b]">
              <AddressForm
                address={address}
                bare
                compact
                localOnly
                searchAppearance="hero"
                onClearSelection={() => { setAddress(null); setError(false); }}
                onSaved={selected => { setAddress(selected); setError(false); }}
              />
            </div>
          ) : null}
          <FreeHourCode />
        </div>
        <div className="grid gap-1.5">
          <button
            className="min-h-[3.25rem] rounded-full border border-white bg-transparent px-6 text-sm font-bold text-white transition hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
            onClick={startQuote}
            type="button"
          >
            Get a quote
          </button>
          <p className="text-center text-xs font-medium text-white/90">No commitment</p>
        </div>
      </div>
      {error ? <p className="mt-2 text-sm text-[#ffdfad]" role="alert">Choose your full address from the suggestions.</p> : null}
    </div>
  );
}

function FreeHourCode() {
  const codeLabel = useRef<HTMLSpanElement>(null);
  const [copyStatus, setCopyStatus] = useState<"copied" | "manual" | null>(null);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(FREE_HOUR_PROMO_CODE);
      setCopyStatus("copied");
    } catch {
      const selection = window.getSelection();
      if (selection && codeLabel.current) {
        const range = document.createRange();
        range.selectNodeContents(codeLabel.current);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      setCopyStatus("manual");
    }
  }

  return (
    <div className="mt-1">
      <button
        className="group inline-flex min-h-11 max-w-full items-center gap-2.5 rounded-full text-left text-xs font-medium text-[#fff6e8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        onClick={() => void copyCode()}
        type="button"
      >
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white bg-white px-2.5 py-1.5 text-[#1c133b] transition group-hover:bg-[#f5f2ef]">
          <span className="select-text text-sm font-bold leading-none tracking-wide" ref={codeLabel}>
            {FREE_HOUR_PROMO_CODE}
          </span>
          {copyStatus === "copied" ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
        </span>
        <span className="min-w-0 leading-tight group-hover:underline">
          Copy this code to use at checkout
        </span>
      </button>
      <p aria-live="polite" className={copyStatus === "manual" ? "text-xs text-white" : "sr-only"}>
        {copyStatus === "copied" ? `${FREE_HOUR_PROMO_CODE} copied.` : copyStatus === "manual" ? "Copy the highlighted code to use at checkout." : null}
      </p>
    </div>
  );
}
