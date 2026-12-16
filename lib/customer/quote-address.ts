import { bookingDraftSchema } from "@/lib/customer/booking-schema";
import { normalizeUkPostcode } from "@/lib/customer/uk-postcode";
import type { Address } from "@/types/customer";

const QUOTE_ADDRESS_KEY = "mundoria-quote-address";

export function saveQuoteAddress(address: Address) {
  const result = bookingDraftSchema.shape.guestAddress.safeParse({
    ...address,
    num_bathrooms: address.num_bathrooms ?? 0,
    num_bedrooms: address.num_bedrooms ?? 0,
    num_other_rooms: address.num_other_rooms ?? 0,
  });
  if (!result.success) return;
  try {
    window.sessionStorage.setItem(QUOTE_ADDRESS_KEY, JSON.stringify(result.data));
  } catch {
    // The postcode in the quote link still gives address search a starting point.
  }
}

export function readQuoteAddress(postcode: string) {
  try {
    const value = window.sessionStorage.getItem(QUOTE_ADDRESS_KEY);
    const result = bookingDraftSchema.shape.guestAddress.safeParse(value ? JSON.parse(value) : null);
    const address = result.success ? result.data : null;
    return address && normalizeUkPostcode(address.postcode) === postcode ? address : null;
  } catch {
    return null;
  }
}
