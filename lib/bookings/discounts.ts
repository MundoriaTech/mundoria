/**
 * Discounts (promo codes, referral credit, the 20% offer) come off the
 * cleaning rate only. Products, equipment, paid extras and the setup fee are
 * never discounted, and cleaner pay never changes: Mundoria absorbs the cost.
 */

export type PromoDiscount = { discount_type: string; discount_value: number };

/** The discount a promo code gives on `cleaningPence` (the labour part of the visit). */
export function promoDiscountPence(promo: PromoDiscount, cleaningPence: number) {
  const base = Math.max(0, Math.round(cleaningPence));
  const value = Number(promo.discount_value) || 0;
  const discount =
    promo.discount_type === "percentage"
      ? Math.round((base * value) / 100)
      : Math.round(value);
  return Math.max(0, Math.min(discount, base));
}
