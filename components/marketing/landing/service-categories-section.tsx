"use client";

import { ChevronDown } from "lucide-react";
import { LazyImage as Image } from "@/components/shared/lazy-image";
import Link from "next/link";
import { useState } from "react";

import {
  categoryFromRoot,
  serviceTypeFromSegment,
} from "@/lib/seo/public-paths";
import { cn } from "@/lib/utils";

const GROUPS = [
  {
    id: "home",
    image: "/images/marketing/landing/residential-hero.jpg",
    imageAlt: "Purple-gloved hands spraying cleaner onto a cloth for a home clean",
    imageClassName: "object-[center_35%]",
    intro: "Come home to a clean space, without doing it all yourself.",
    label: "House",
    items: [
      {
        description: "Everyday upkeep, on a schedule that works for you.",
        href: "/house-cleaning/regular",
        label: "Regular cleaning",
      },
      {
        description: "A helping hand when your home needs a reset.",
        href: "/house-cleaning/one-off",
        label: "One-off cleaning",
      },
      {
        description: "Ready to leave, or ready to arrive.",
        href: "/moving-cleaning/move-in-move-out",
        label: "Move-in / move-out",
      },
      {
        description: "A checkout clean for landlord and agent standards.",
        href: "/moving-cleaning/end-of-tenancy",
        label: "End of tenancy",
      },
      {
        description: "A turnover so the place is guest-ready.",
        href: "/airbnb-cleaning/shortlet",
        label: "Airbnb/Shortlet",
      },
    ],
    notes: [
      "See your estimated price before you book",
      "Book a one-off clean or schedule it regularly",
      "We’ll match you with a vetted cleaner",
    ],
  },
  {
    id: "workplace",
    image: "/images/marketing/landing/commercial-hero.jpg",
    imageAlt: "A cleaner in pink gloves wiping a table with spray and cloth",
    imageClassName: "object-[center_28%]",
    intro: "You’ve got a business to run. Let us handle the cleaning for your office, shop, school or shared space.",
    label: "Workspace",
    items: [
      {
        description: "Desks, bathrooms and shared rooms.",
        href: "/workspace-cleaning/office",
        label: "Office cleaning",
      },
      {
        description: "Shops, cafés and guest areas.",
        href: "/workspace-cleaning/retail-and-hospitality",
        label: "Retail and hospitality",
      },
      {
        description: "Schools and learning spaces.",
        href: "/workspace-cleaning/education",
        label: "Education",
      },
      {
        description: "Halls, stairs and shared blocks.",
        href: "/workspace-cleaning/communal-areas",
        label: "Communal areas",
      },
    ],
    notes: [
      "Book a one-off clean or schedule it regularly",
      "See your estimated price before you book",
      "We’ll match you with a vetted cleaner",
    ],
  },
  {
    id: "recovery",
    image: "/images/marketing/landing/recovery-hero.jpg",
    imageAlt: "A cleaner scrubbing the floor with spray and brush",
    imageClassName: "object-[center_30%]",
    intro: "When you need time to rest, let us take care of the cleaning.",
    label: "Recovery",
    items: [
      {
        description: "Extra help around the house.",
        href: "/recovery-cleaning/pregnancy-and-postpartum",
        label: "Pregnancy and postpartum",
      },
      {
        description: "A home ready for coming back.",
        href: "/recovery-cleaning/hospital-discharge",
        label: "Hospital discharge",
      },
      {
        description: "Practical help at a hard time.",
        href: "/recovery-cleaning/bereavement-support",
        label: "Bereavement support",
      },
    ],
    notes: [
      "Get help keeping your space clean while you recover",
      "Tell us what you need before your cleaner arrives",
      "Help with cleaning, not medical or personal care",
    ],
  },
] as const;

export function ServiceCategoriesSection({
  bookingHref,
}: {
  bookingHref: string;
}) {
  const [activeId, setActiveId] = useState<(typeof GROUPS)[number]["id"]>("home");
  const [openLabel, setOpenLabel] = useState<string | null>(null);
  const active = GROUPS.find((group) => group.id === activeId) ?? GROUPS[0];
  const setupOnly = bookingHref === "/setup";

  function selectGroup(id: (typeof GROUPS)[number]["id"]) {
    setActiveId(id);
    setOpenLabel(null);
  }

  return (
    <section
      className="relative z-10 -mt-6 px-3 pb-2 sm:-mt-10 sm:px-8 sm:pb-4 lg:-mt-2"
      id="services"
    >
      <div className="mx-auto max-w-6xl rounded-[1.35rem] bg-[#f6f1e7] px-4 py-5 shadow-[0_24px_60px_rgba(28,19,59,0.18)] sm:rounded-[2rem] sm:px-8 sm:py-9 lg:px-10 lg:py-10">
        <h2 className="text-balance text-[1.45rem] font-semibold tracking-[-0.03em] text-[#1c133b] sm:text-[2rem]">
          What kind of cleaning do you need?
        </h2>

        <div
          className="mt-5 grid grid-cols-3 gap-2 sm:mt-8 sm:gap-3"
          role="tablist"
          aria-label="Cleaning categories"
        >
          {GROUPS.map((group) => {
            const selected = group.id === active.id;
            return (
              <button
                aria-selected={selected}
                className={cn(
                  "flex min-h-11 items-center justify-center rounded-full border px-2 text-center text-[13px] font-semibold leading-tight transition sm:min-h-12 sm:px-4 sm:text-sm",
                  selected
                    ? "border-[#1c133b] bg-[#1c133b] text-white"
                    : "border-[#1c133b]/25 bg-transparent text-[#1c133b] hover:border-[#1c133b] hover:bg-white",
                )}
                key={group.id}
                onClick={() => selectGroup(group.id)}
                role="tab"
                type="button"
              >
                {group.label}
              </button>
            );
          })}
        </div>

        <div className="mt-5 grid items-start gap-5 sm:mt-8 sm:gap-8 md:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] md:gap-8 lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)] lg:gap-12">
          <div
            className={cn(
              "relative w-full overflow-hidden rounded-[1rem] bg-[#efe6d8] aspect-[3/2] lg:rounded-[1.15rem]",
              active.id === "home"
                ? "md:aspect-[3/4] lg:aspect-[4/5]"
                : "md:aspect-[5/4] lg:aspect-square",
            )}
          >
            <Image
              alt={active.imageAlt}
              className={cn("object-cover", active.imageClassName)}
              fill
              key={active.id}
              sizes="(min-width: 1024px) 380px, (min-width: 768px) 40vw, 100vw"
              src={active.image}
            />
          </div>

          <div>
            <p className="max-w-md text-sm leading-6 text-[#3d3a48] sm:text-[15px]">
              {active.intro}
            </p>
            <ul className="mt-4 divide-y divide-[#eadfce] border-b border-[#eadfce] sm:mt-6">
              {active.items.map((item) => {
                const open = openLabel === item.label;
                const bookHref = setupOnly
                  ? bookingHref
                  : bookingHrefForPage(item.href, bookingHref);
                const panelId = `category-actions-${item.href.split("/").filter(Boolean).join("-")}`;
                return (
                  <li key={item.label}>
                    <button
                      aria-controls={panelId}
                      aria-expanded={open}
                      className="flex w-full items-center justify-between gap-3 py-3.5 text-left sm:gap-4 sm:py-4"
                      onClick={() =>
                        setOpenLabel((current) =>
                          current === item.label ? null : item.label,
                        )
                      }
                      type="button"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="text-[16px] font-semibold tracking-[-0.02em] text-[#2a2158] sm:text-[17px]">
                          {item.label}
                        </span>
                        <span className="mt-1 block max-w-sm text-sm leading-5 text-[#5c5670]">
                          {item.description}
                        </span>
                      </span>
                      <ChevronDown
                        aria-hidden
                        className={cn(
                          "h-4 w-4 shrink-0 text-[#2a2158] transition",
                          open && "rotate-180",
                        )}
                        strokeWidth={1.75}
                      />
                    </button>
                    {open ? (
                      <div className="flex flex-wrap gap-2 pb-4" id={panelId}>
                        <Link
                          className="inline-flex h-11 items-center justify-center rounded-full border border-[#2a2158] px-5 text-sm font-semibold text-[#2a2158] transition hover:bg-[#2a2158] hover:text-white touch-manipulation sm:h-9 sm:px-4 sm:text-[13px]"
                          href={item.href}
                        >
                          Read more
                          <span className="sr-only"> about {item.label}</span>
                        </Link>
                        <Link
                          className="inline-flex h-11 items-center justify-center rounded-full bg-[#2a2158] px-5 text-sm font-semibold text-white transition hover:bg-[#3d3470] touch-manipulation sm:h-9 sm:px-4 sm:text-[13px]"
                          href={bookHref}
                        >
                          Book now
                        </Link>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Book straight into the service a public page is about, e.g.
 * `/house-cleaning/one-off` → `/booking/new?service=one_off`. Falls back to
 * the page's category, then the plain booking link.
 */
function bookingHrefForPage(pageHref: string, fallback: string) {
  const [root, segment] = pageHref.split("/").filter(Boolean);
  const serviceType = segment ? serviceTypeFromSegment(segment) : undefined;
  if (serviceType) return `/booking/new?service=${serviceType}`;
  const category = root ? categoryFromRoot(root) : null;
  return category ? `/booking/new?category=${category}` : fallback;
}
