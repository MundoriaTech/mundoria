"use client";

import { useEffect, useState } from "react";
import type { TrustpilotReviews } from "@/lib/trustpilot/reviews";

const PROFILE = "https://www.trustpilot.com/review/mundoria.co.uk";

export function useTrustpilotReviews() {
  const [data, setData] = useState<TrustpilotReviews | null>(null);
  useEffect(() => {
    let active = true;
    let request: AbortController | undefined;
    const refresh = async () => {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        const response = await fetch("/api/trustpilot-reviews", { cache: "no-store", signal: controller.signal });
        const payload = response.ok ? await response.json() as { reviews: TrustpilotReviews | null } : null;
        if (active && !controller.signal.aborted) setData(payload?.reviews ?? null);
      } catch {
        if (active && !controller.signal.aborted) setData(null);
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 3600000);
    return () => { active = false; request?.abort(); window.clearInterval(timer); };
  }, []);
  return data;
}

export function TrustpilotMark() {
  return (
    // Official Trustpilot logo asset, not a custom approximation.
    // eslint-disable-next-line @next/next/no-img-element
    <img src="https://images-static.trustpilot.com/api/logos/light-bg/120x14.png" alt="Trustpilot" width={120} height={14} className="h-3.5 w-auto" referrerPolicy="no-referrer" />
  );
}

export function TrustpilotReviewsLink({ data }: { data: TrustpilotReviews | null }) {
  return (
    <a className="inline-flex items-center justify-center gap-2 rounded-full border border-[#e8e0f4] bg-white px-4 py-2.5 text-sm font-medium text-[#202124] transition hover:bg-[#f8f9fa]" href={PROFILE} rel="noopener noreferrer" target="_blank">
      {data && data.reviewCount > 0 ? <><TrustpilotMark /><span>TrustScore {data.trustScore.toFixed(1)} · {data.reviewCount.toLocaleString("en-GB")} reviews</span></> : "Read our reviews on Trustpilot"}
    </a>
  );
}
