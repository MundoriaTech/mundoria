import type { ReactNode } from "react";

import { LANDING_NAV_BLOCK } from "@/components/marketing/landing/nav-metrics";
import { CategoryHeroOverlay } from "@/components/marketing/service-category/category-hero-overlay";
import { LazyImage as Image } from "@/components/shared/lazy-image";
import { cn } from "@/lib/utils";

export const SERVICE_HERO_TITLE_CLASS =
  "text-balance text-[2rem] font-semibold leading-[1.05] tracking-[-0.04em] text-white min-[400px]:text-[2.35rem] sm:text-5xl lg:text-[3.25rem]";

export function ServicePhotoHero({
  allowContentOverflow = false,
  alt,
  children,
  image,
  imagePosition = "object-[center_30%]",
  mobileOverlay,
}: {
  allowContentOverflow?: boolean;
  alt: string;
  children: ReactNode;
  image: string;
  imagePosition?: string;
  mobileOverlay?: boolean;
}) {
  return (
    <section
      className={cn("relative isolate bg-[#221632]", allowContentOverflow ? "z-10" : "overflow-hidden")}
      style={{ marginTop: `calc(-1 * ${LANDING_NAV_BLOCK})` }}
    >
      <div className="absolute inset-0 overflow-hidden">
        <Image alt={alt} className={cn("object-cover", imagePosition)} fill priority sizes="100vw" src={image} />
        <CategoryHeroOverlay />
        {mobileOverlay ? (
          <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-[#1c133b]/45 via-[#1c133b]/15 to-[#1c133b]/35 lg:hidden" />
        ) : null}
      </div>
      <div
        className="relative mx-auto flex min-h-[22rem] w-full max-w-[1400px] flex-col justify-end px-4 pb-8 sm:min-h-[26rem] sm:px-8 sm:pb-10 lg:min-h-[28rem] lg:px-12 lg:pb-12"
        style={{ paddingTop: `calc(${LANDING_NAV_BLOCK} + 2rem)` }}
      >
        <div className="relative">{children}</div>
      </div>
    </section>
  );
}
