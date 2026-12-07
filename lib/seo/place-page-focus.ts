import { canBrowseAppRoutes } from "@/lib/supabase/config";
import type { CoverageLinkFocus } from "@/lib/seo/birmingham-coverage";
import { marketingServiceBySlug } from "@/lib/seo/marketing";

export type PlacePageFocus = CoverageLinkFocus & {
  serviceLabel?: string;
};

const CATEGORIES = [
  "commercial",
  "moving_home",
  "recovery",
  "residential",
  "short_term_rental",
] as const;

export function readPlacePageFocus(searchParams: {
  category?: string | string[];
  service?: string | string[];
}): PlacePageFocus {
  const categoryRaw = Array.isArray(searchParams.category)
    ? searchParams.category[0]
    : searchParams.category;
  const serviceRaw = Array.isArray(searchParams.service)
    ? searchParams.service[0]
    : searchParams.service;
  const service = serviceRaw ? marketingServiceBySlug(serviceRaw) : null;
  if (service) {
    return { serviceLabel: service.label, serviceSlug: service.slug };
  }
  const category = CATEGORIES.find((item) => item === categoryRaw);
  return category ? { category } : {};
}

export function cleaningPlaceTitle({
  category,
  place,
  preposition,
  serviceLabel,
}: {
  category?: PlacePageFocus["category"];
  place: string;
  preposition: "in" | "near";
  serviceLabel?: string;
}) {
  if (serviceLabel) return `${serviceLabel} ${preposition} ${place}`;
  if (category === "commercial") return `Workspace cleaners ${preposition} ${place}`;
  if (category === "recovery") return `Recovery cleaners ${preposition} ${place}`;
  if (category === "moving_home") {
    return `Moving home cleaners ${preposition} ${place}`;
  }
  if (category === "short_term_rental") {
    return `Short-let cleaners ${preposition} ${place}`;
  }
  if (category === "residential" || preposition === "in") {
    return `House cleaners ${preposition} ${place}`;
  }
  return `Cleaners near ${place}`;
}

export function cleaningPlaceIntro({
  category,
  scope,
  serviceLabel,
}: {
  category?: PlacePageFocus["category"];
  scope: "places" | "towns";
  serviceLabel?: string;
}) {
  const where = scope === "towns" ? "towns" : "places";
  if (serviceLabel) {
    return `${serviceLabel} is available in these ${where} and their surroundings:`;
  }
  if (category === "commercial") {
    return `Workspace cleaning is available in these ${where} and their surroundings:`;
  }
  if (category === "recovery") {
    return `Recovery cleaning is available in these ${where} and their surroundings:`;
  }
  if (category === "residential") {
    return `House cleaning is available in these ${where} and their surroundings:`;
  }
  if (category === "moving_home") {
    return `Moving home cleaning is available in these ${where} and their surroundings:`;
  }
  if (category === "short_term_rental") {
    return `Short-let cleaning is available in these ${where} and their surroundings:`;
  }
  return `Mundoria cleaners are available in these ${where} and their surroundings:`;
}

export function surroundingTownsIntro({
  category,
  serviceLabel,
}: {
  category?: PlacePageFocus["category"];
  serviceLabel?: string;
}) {
  if (serviceLabel) {
    return `${serviceLabel} is also available in these surrounding towns:`;
  }
  if (category === "commercial") {
    return "Workspace cleaning is also available in these surrounding towns:";
  }
  if (category === "recovery") {
    return "Recovery cleaning is also available in these surrounding towns:";
  }
  if (category === "residential") {
    return "House cleaning is also available in these surrounding towns:";
  }
  if (category === "moving_home") {
    return "Moving home cleaning is also available in these surrounding towns:";
  }
  if (category === "short_term_rental") {
    return "Short-let cleaning is also available in these surrounding towns:";
  }
  return "Mundoria cleaners are also available in these surrounding towns:";
}

export function bookingHrefForFocus(
  configured: boolean,
  focus: PlacePageFocus,
) {
  if (!canBrowseAppRoutes()) return "/setup";
  if (focus.serviceSlug) {
    const service = marketingServiceBySlug(focus.serviceSlug);
    if (service) return service.bookingHref;
  }
  if (focus.category) return `/booking/new?category=${focus.category}`;
  return "/booking/new";
}
