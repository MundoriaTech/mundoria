import type { BookingEditPanelProps } from "@/components/admin/booking-edit-panel";
import { FULLY_EDITABLE_STATUSES, NOTES_ONLY_STATUSES } from "@/lib/admin/booking-edit";
import { isStandardVisitCadence } from "@/lib/bookings/custom-visit-dates";
import { SERVICE_ADD_ONS, serviceDefinition } from "@/lib/customer/services";

type AddressRow = {
  address_line_1?: string | null;
  address_line_2?: string | null;
  city?: string | null;
  id: string;
  num_bathrooms?: number | null;
  num_bedrooms?: number | null;
  num_other_rooms?: number | null;
  postcode?: string | null;
};

/** The booking fields the edit panel needs (a `bookings` row). */
export type EditablePanelBooking = {
  access_instructions?: string | null;
  address?: AddressRow | AddressRow[] | null;
  address_id: string;
  booked_num_bathrooms?: number | null;
  booked_num_bedrooms?: number | null;
  booked_num_other_rooms?: number | null;
  cleaner_id?: string | null;
  cleaning_standard?: string | null;
  commercial_spaces?: unknown;
  customer_id: string;
  estimated_duration_hours?: number | string | null;
  id: string;
  is_recurring?: boolean | null;
  parent_booking_id?: string | null;
  recurrence_pattern?: string | null;
  scheduled_date: string;
  scheduled_start_time: string | null;
  service_type: string;
  special_instructions?: string | null;
  status: string;
};

function addressLabel(address: AddressRow) {
  const line = String(address.address_line_1 ?? "");
  return address.postcode && !line.toUpperCase().includes(String(address.postcode).toUpperCase())
    ? `${line}, ${address.postcode}`
    : line;
}

/**
 * Props for the admin Edit booking panel, or null when the booking can't be
 * edited (finished, cancelled…). Shared by the booking page and the
 * customer's admin profile so both edit the same way.
 */
export function bookingEditPanelProps(input: {
  addOnIds: string[];
  addresses: AddressRow[];
  booking: EditablePanelBooking;
}): BookingEditPanelProps | null {
  const { booking } = input;
  const editable = (FULLY_EDITABLE_STATUSES as readonly string[]).includes(booking.status);
  const notesOnly = (NOTES_ONLY_STATUSES as readonly string[]).includes(booking.status);
  if (!editable && !notesOnly) return null;
  const live = (Array.isArray(booking.address) ? booking.address[0] : booking.address) ?? null;
  // Keep the booking's own address in the list even if it's since been archived.
  const addresses = [...input.addresses];
  if (live && !addresses.some((row) => row.id === live.id)) addresses.unshift(live);
  const category = serviceDefinition(booking.service_type as never).category;
  return {
    addOnOptions: SERVICE_ADD_ONS.filter((addOn) => !addOn.categories || addOn.categories.includes(category)).map(
      (addOn) => ({ id: addOn.id, label: addOn.label }),
    ),
    addresses: addresses.map((address) => ({
      city: address.city ?? "",
      id: address.id,
      label: addressLabel(address),
      line1: address.address_line_1 ?? "",
      line2: address.address_line_2 ?? "",
      postcode: address.postcode ?? "",
    })),
    bookingId: booking.id,
    customerId: booking.customer_id,
    hasCleaner: Boolean(booking.cleaner_id),
    initial: {
      accessInstructions: booking.access_instructions ?? "",
      addOns: input.addOnIds,
      addressId: booking.address_id,
      bathrooms: booking.booked_num_bathrooms ?? live?.num_bathrooms ?? 1,
      bedrooms: booking.booked_num_bedrooms ?? live?.num_bedrooms ?? 1,
      cleaningStandard: booking.cleaning_standard ?? "enhanced",
      durationHours: Number(booking.estimated_duration_hours ?? 2),
      otherRooms: booking.booked_num_other_rooms ?? live?.num_other_rooms ?? 0,
      scheduledDate: booking.scheduled_date,
      scheduledTime: String(booking.scheduled_start_time ?? "").slice(0, 5),
      specialInstructions: booking.special_instructions ?? "",
    },
    isOffice: booking.service_type === "office" && Boolean(booking.commercial_spaces),
    notesOnly,
    recurringPlanId: booking.service_type === "regular" && booking.is_recurring &&
      (booking.recurrence_pattern === "custom" || isStandardVisitCadence(booking.recurrence_pattern))
      ? booking.parent_booking_id ?? booking.id : undefined,
  };
}
