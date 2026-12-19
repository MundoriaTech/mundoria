import { promoDiscountPence } from "@/lib/bookings/discounts";
import { PERCENT_OFFER_KIND, PERCENT_OFFER_PERCENT } from "@/lib/bookings/percent-offer";

/**
 * Regular cleans of this many hours or less get their promotion on the
 * second visit, not the first. Longer bookings and one-off cleans are
 * unchanged.
 */
export const DEFERRED_OFFER_MAX_HOURS = 2;

export function offerMovesToSecondVisit({
  durationHours,
  isRecurring,
}: {
  durationHours: number | null | undefined;
  isRecurring: boolean | null | undefined;
}) {
  const hours = Number(durationHours);
  return Boolean(isRecurring) && Number.isFinite(hours) && hours > 0 && hours <= DEFERRED_OFFER_MAX_HOURS;
}

/** A promotion waiting for the series' second visit (bookings.deferred_offer). */
export type DeferredOffer = {
  /** bookings.offer_kind for the visit that gets it ("free_hour", "free_hour_code", "percent_20") or null for a promo code alone. */
  offerKind: string | null;
  /** Extra free hours on site for that visit. */
  freeHours: number;
  promoCodeId: string | null;
  /** Off the cleaning rate only. */
  discount: { type: "fixed" | "percentage"; value: number } | null;
  appliedToBookingId?: string | null;
};

export function parseDeferredOffer(value: unknown): DeferredOffer | null {
  let raw = value;
  if (typeof raw === "string") {
    if (!raw) return null;
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const freeHours = Math.max(0, Number(row.freeHours ?? 0) || 0);
  const discountRow = row.discount as Record<string, unknown> | null | undefined;
  const discount =
    discountRow && (discountRow.type === "fixed" || discountRow.type === "percentage") && Number(discountRow.value) > 0
      ? { type: discountRow.type as "fixed" | "percentage", value: Number(discountRow.value) }
      : null;
  const offerKind = typeof row.offerKind === "string" && row.offerKind ? row.offerKind : null;
  const promoCodeId = typeof row.promoCodeId === "string" && row.promoCodeId ? row.promoCodeId : null;
  if (!freeHours && !discount && !offerKind) return null;
  return {
    appliedToBookingId: typeof row.appliedToBookingId === "string" ? row.appliedToBookingId : null,
    discount,
    freeHours,
    offerKind,
    promoCodeId,
  };
}

/** The promotion chosen at checkout, to keep for the second visit. */
export function deferredOfferFrom({
  freeHours,
  offerKind,
  percentOffer,
  promo,
}: {
  freeHours: number;
  offerKind: string | null;
  percentOffer: boolean;
  promo: { discount_type: "fixed" | "percentage"; discount_value: number; id: string } | null;
}): DeferredOffer | null {
  const discount = percentOffer
    ? { type: "percentage" as const, value: PERCENT_OFFER_PERCENT }
    : promo
      ? { type: promo.discount_type, value: Number(promo.discount_value) }
      : null;
  const offer: DeferredOffer = {
    discount,
    freeHours: Math.max(0, freeHours),
    offerKind: percentOffer ? PERCENT_OFFER_KIND : offerKind,
    promoCodeId: percentOffer ? null : (promo?.id ?? null),
  };
  return offer.freeHours > 0 || offer.discount || offer.offerKind ? offer : null;
}

/** The discount the offer gives on a visit's cleaning amount. */
export function deferredDiscountPence(offer: DeferredOffer, cleaningPence: number) {
  if (!offer.discount) return 0;
  return promoDiscountPence(
    { discount_type: offer.discount.type, discount_value: offer.discount.value },
    cleaningPence,
  );
}
