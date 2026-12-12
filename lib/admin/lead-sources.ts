/**
 * Classify incoming leads into marketing channels and promo/offer types
 * for the Lead sources admin dashboard.
 */

export type LeadSourceRow = {
  booked_at: string | null;
  created_at: string;
  id: string;
  source: string | null;
  utm_campaign: string | null;
  utm_medium: string | null;
  utm_source: string | null;
};

export type ChannelKey =
  | "google"
  | "meta"
  | "promo_landing"
  | "website_signup"
  | "abandoned_booking"
  | "newsletter"
  | "referral"
  | "phone_walk_in"
  | "other";

export type PromoKey =
  | "free_hour"
  | "meta_20_off"
  | "site_popup"
  | "referral"
  | "none";

export const CHANNEL_LABELS: Record<ChannelKey, string> = {
  abandoned_booking: "Abandoned booking",
  google: "Google",
  meta: "Meta (Facebook / Instagram)",
  newsletter: "Mundoria Mag",
  other: "Other / unknown",
  phone_walk_in: "Phone, walk-in & events",
  promo_landing: "Promo landing pages",
  referral: "Referral",
  website_signup: "Website signup",
};

/** Plain-English meaning of each channel bucket. */
export const CHANNEL_HELP: Record<ChannelKey, string> = {
  abandoned_booking:
    "Started a booking, then left before paying. Counted when we save the draft as a lead.",
  google:
    "Came via Google Ads or Google search tracking (utm_source google, or paid-search mediums like cpc/ppc).",
  meta: "Came via Facebook or Instagram, including the Meta 20% off landing page.",
  newsletter: "Signed up to Mundoria Mag (the newsletter).",
  other:
    "Source missing, marked other/unknown, or a tag we do not yet map to a named channel.",
  phone_walk_in:
    "Logged by the desk as a phone call, walk-in, event, or generic social (not a tracked Meta/Google click).",
  promo_landing:
    "Used a Mundoria offer page (book 2 get 1 free, or the site free-hour popup), not a paid-ads click.",
  referral: "Came through a customer or cleaner referral code.",
  website_signup:
    "Created an account on the website without a paid-ad or promo tag.",
};

export const PROMO_LABELS: Record<PromoKey, string> = {
  free_hour: "Book 2 get 1 free / free hour",
  meta_20_off: "Meta 20% off",
  none: "No promo / general interest",
  referral: "Referral",
  site_popup: "Site popup (free hour)",
};

/** Plain-English meaning of each offer bucket. */
export const PROMO_HELP: Record<PromoKey, string> = {
  free_hour: "Landed on the book-2-get-1-free / extra hour offer page.",
  meta_20_off: "Used the Meta 20% off first-clean page.",
  none: "The lead record has no recognised offer tag.",
  referral: "Used a referral, not a paid promo.",
  site_popup:
    "Used the website popup that gives a free first hour (separate from the dedicated offer page).",
};

const RAW_SOURCE_LABELS: Record<string, string> = {
  "book-2-get-1-free": "Book 2 get 1 free page",
  booking_draft: "Abandoned booking draft",
  event: "Event (desk)",
  "mag-newsletter": "Mundoria Mag signup",
  "meta-20-off": "Meta 20% off page",
  other: "Other",
  phone_call: "Phone call (desk)",
  referral: "Referral",
  "site-popup-1h-free": "Site free-hour popup",
  signup: "Website signup",
  social_media: "Social (desk, not Meta ads)",
  unknown: "Unknown / blank",
  walk_in: "Walk-in (desk)",
};

export function rawSourceLabel(source: string) {
  return Object.hasOwn(RAW_SOURCE_LABELS, source) ? RAW_SOURCE_LABELS[source] : source;
}

export const CHANNEL_COLORS: Record<ChannelKey, string> = {
  abandoned_booking: "#9a91b0",
  google: "#4285F4",
  meta: "#1877F2",
  newsletter: "#c79c66",
  other: "#c4bdd4",
  phone_walk_in: "#5a5470",
  promo_landing: "#823fb2",
  referral: "#2f9e76",
  website_signup: "#1c133b",
};

export const PROMO_COLORS: Record<PromoKey, string> = {
  free_hour: "#823fb2",
  meta_20_off: "#1877F2",
  none: "#c4bdd4",
  referral: "#2f9e76",
  site_popup: "#c79c66",
};

function norm(value: string | null | undefined) {
  return String(value ?? "").trim().toLowerCase();
}

function includesAny(haystack: string, needles: string[]) {
  return needles.some((needle) => haystack.includes(needle));
}

/** Paid / social channel from UTMs and known lead source tags. */
export function classifyChannel(row: LeadSourceRow): ChannelKey {
  const source = norm(row.source);
  const utmSource = norm(row.utm_source);
  const utmMedium = norm(row.utm_medium);
  const blob = `${source} ${utmSource} ${utmMedium}`;

  if (source === "meta-20-off" || includesAny(blob, ["facebook", "instagram", "meta", "fb"])) {
    return "meta";
  }
  if (
    includesAny(blob, ["google", "adwords", "googleads", "gads"]) ||
    utmMedium === "cpc" ||
    utmMedium === "ppc"
  ) {
    return "google";
  }
  if (source === "book-2-get-1-free" || source === "site-popup-1h-free") {
    return "promo_landing";
  }
  if (source === "referral" || utmSource === "referral") return "referral";
  if (source === "booking_draft") return "abandoned_booking";
  if (source === "mag-newsletter") return "newsletter";
  if (source === "signup") return "website_signup";
  if (["phone_call", "walk_in", "event", "social_media"].includes(source)) {
    return "phone_walk_in";
  }
  if (source === "other" || source === "unknown" || !source) return "other";
  return "other";
}

/** Offer / promo flavour attached to the lead. */
export function classifyPromo(row: LeadSourceRow): PromoKey {
  const source = norm(row.source);
  if (source === "meta-20-off") return "meta_20_off";
  if (source === "site-popup-1h-free") return "site_popup";
  if (source === "book-2-get-1-free") return "free_hour";
  if (source === "referral") return "referral";
  return "none";
}

export type NamedCount = { key: string; label: string; value: number };
export type CampaignCount = {
  booked: number;
  campaign: string;
  channel: ChannelKey;
  leads: number;
};

export type LeadSourcesSnapshot = {
  byChannel: NamedCount[];
  byPromo: NamedCount[];
  byRawSource: NamedCount[];
  campaigns: CampaignCount[];
  daily: Array<{ date: string; leads: number }>;
  totals: {
    booked: number;
    last7Days: number;
    leads: number;
  };
};

function countMapToList(
  map: Map<string, number>,
  labelOf: (key: string) => string,
): NamedCount[] {
  return Array.from(map.entries())
    .map(([key, value]) => ({ key, label: labelOf(key), value }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

export function buildLeadSourcesSnapshot(
  rows: LeadSourceRow[],
  options: { includeMeta: boolean } = { includeMeta: true },
): LeadSourcesSnapshot {
  const visible = options.includeMeta
    ? rows
    : rows.filter((row) => norm(row.source) !== "meta-20-off");

  const channelCounts = new Map<string, number>();
  const promoCounts = new Map<string, number>();
  const rawCounts = new Map<string, number>();
  const campaignMap = new Map<string, CampaignCount>();
  const dailyMap = new Map<string, number>();

  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  let booked = 0;
  let last7Days = 0;

  for (const row of visible) {
    const channel = classifyChannel(row);
    const promo = classifyPromo(row);
    const raw = String(row.source ?? "unknown").trim() || "unknown";
    const created = Date.parse(row.created_at);
    const day = row.created_at.slice(0, 10);

    channelCounts.set(channel, (channelCounts.get(channel) ?? 0) + 1);
    promoCounts.set(promo, (promoCounts.get(promo) ?? 0) + 1);
    rawCounts.set(raw, (rawCounts.get(raw) ?? 0) + 1);
    dailyMap.set(day, (dailyMap.get(day) ?? 0) + 1);

    if (row.booked_at) booked += 1;
    if (Number.isFinite(created) && created >= weekAgo) last7Days += 1;

    const campaign =
      String(row.utm_campaign || row.utm_source || "").trim() || "No campaign tag";
    const campaignKey = `${channel}::${campaign}`;
    const entry = campaignMap.get(campaignKey) ?? {
      booked: 0,
      campaign,
      channel,
      leads: 0,
    };
    entry.leads += 1;
    if (row.booked_at) entry.booked += 1;
    campaignMap.set(campaignKey, entry);
  }

  return {
    byChannel: countMapToList(channelCounts, (key) => CHANNEL_LABELS[key as ChannelKey] ?? key),
    byPromo: countMapToList(promoCounts, (key) => PROMO_LABELS[key as PromoKey] ?? key),
    byRawSource: countMapToList(rawCounts, rawSourceLabel),
    campaigns: Array.from(campaignMap.values())
      .sort((a, b) => b.leads - a.leads || a.campaign.localeCompare(b.campaign))
      .slice(0, 20),
    daily: Array.from(dailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-42)
      .map(([date, leads]) => ({ date, leads })),
    totals: {
      booked,
      last7Days,
      leads: visible.length,
    },
  };
}
