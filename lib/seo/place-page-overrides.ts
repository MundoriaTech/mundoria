/**
 * Hand-written copy for individual place pages, from the location content
 * docs. Keyed by place slug and applied only to the house-cleaning place
 * page - other categories and service pages for the same place keep the
 * generic copy. `{from}` is replaced with the live "from" rate label
 * (e.g. £17.50/h) and `{fromPerHour}` with the same rate per hour, so
 * prices here always match the admin rate card.
 */
export type PlacePageOverride = {
  featureBand: {
    cardBodies: readonly [string, string, string];
    heading: string;
  };
  hero: {
    bullets: readonly [string, string, string];
    subtitle: string;
    title: string;
  };
  nearbyHeading: string;
  nearbyIntro: string;
  reviewsHeading: string;
};

const PLACE_PAGE_OVERRIDES: Record<string, PlacePageOverride> = {
  // Hall Green is in Birmingham (B28), on the Solihull border.
  // Content doc: "Cleaners in Hall Green" (Dec 2026).
  "hall-green-solihull-border": {
    featureBand: {
      cardBodies: [
        "Book your Hall Green clean, get updates and manage payments in one place.",
        "House cleaning starts from {fromPerHour}, and you see the estimated time and price first.",
        "We look at your home, postcode and timing to match an experienced local cleaner.",
      ],
      heading: "House cleaners in Hall Green, without the hassle.",
    },
    hero: {
      bullets: [
        "Cleaning from {from}",
        "Book once or schedule regularly",
        "Vetted, insured cleaners near you",
      ],
      subtitle:
        "House cleaners for Hall Green and the Solihull border: regular, deep and one-off cleans",
      title: "Cleaners in Hall Green",
    },
    nearbyHeading: "House cleaners near Hall Green",
    nearbyIntro:
      "House cleaning is also available in these places near Hall Green and the Solihull border:",
    reviewsHeading: "Cleaning reviews in Hall Green",
  },
};

export function placePageOverride(slug: string): PlacePageOverride | null {
  return PLACE_PAGE_OVERRIDES[slug] ?? null;
}

/** Fill the price tokens in override copy with the live rate label. */
export function fillPlaceOverridePrice(text: string, fromLabel: string) {
  return text
    .split("{fromPerHour}")
    .join(fromLabel.replace(/\/h$/, " per hour"))
    .split("{from}")
    .join(fromLabel);
}
