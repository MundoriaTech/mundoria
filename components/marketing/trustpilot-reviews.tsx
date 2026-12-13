"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { readConsent } from "@/lib/analytics/consent";

const PROFILE = "https://www.trustpilot.com/review/mundoria.co.uk";
const businessUnitId = process.env.NEXT_PUBLIC_TRUSTPILOT_BUSINESS_UNIT_ID?.trim();
const templateId = process.env.NEXT_PUBLIC_TRUSTPILOT_TEMPLATE_ID?.trim();
const height = process.env.NEXT_PUBLIC_TRUSTPILOT_WIDGET_HEIGHT?.trim() || "240px";
const configured = Boolean(businessUnitId && templateId);

type TrustpilotWindow = Window & {
  Trustpilot?: { loadFromElement: (element: HTMLElement, force?: boolean) => void };
};

export function TrustpilotReviewsLink() {
  return (
    <a
      className="inline-flex items-center justify-center rounded-full border border-[#e8e0f4] bg-white px-4 py-2.5 text-sm font-medium text-[#202124] shadow-[0_1px_2px_rgba(60,64,67,0.08),0_8px_24px_rgba(60,64,67,0.08)] transition hover:bg-[#f8f9fa]"
      href={PROFILE}
      rel="noopener noreferrer"
      target="_blank"
    >
      Read our reviews on Trustpilot
    </a>
  );
}

export function TrustpilotReviewsWidget() {
  const ref = useRef<HTMLDivElement>(null);
  const [consented, setConsented] = useState(false);

  useEffect(() => {
    const update = () => setConsented(Boolean(readConsent()?.marketing));
    update();
    window.addEventListener("mundoria:consent-updated", update);
    window.addEventListener("storage", update);
    return () => {
      window.removeEventListener("mundoria:consent-updated", update);
      window.removeEventListener("storage", update);
    };
  }, []);

  // Do not load an optional third-party widget before consent or without
  // a template explicitly provisioned in Mundoria's Trustpilot account.
  if (!configured || !consented) return null;

  return (
    <div className="mt-10 border-t border-[#e6e1ee] pt-8">
      <h3 className="mb-5 text-center text-lg font-semibold text-[#1c133b]">
        Reviews on Trustpilot
      </h3>
      <div
        ref={ref}
        className="trustpilot-widget"
        data-locale="en-GB"
        data-template-id={templateId}
        data-businessunit-id={businessUnitId}
        data-style-height={height}
        data-style-width="100%"
        data-theme="light"
      >
        <a href={PROFILE} rel="noopener noreferrer" target="_blank">
          Read Mundoria reviews on Trustpilot
        </a>
      </div>
      <Script
        id="mundoria-trustpilot-bootstrap"
        src="https://widget.trustpilot.com/bootstrap/v5/tp.widget.bootstrap.min.js"
        strategy="afterInteractive"
        onReady={() => {
          if (ref.current) {
            (window as TrustpilotWindow).Trustpilot?.loadFromElement(ref.current, true);
          }
        }}
      />
    </div>
  );
}
