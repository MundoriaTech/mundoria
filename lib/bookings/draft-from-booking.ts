import { SERVICE_ADD_ONS, SERVICES } from "@/lib/customer/services";
import type { BookingDraft, CleaningStandard, ServiceType } from "@/types/customer";

type BookingLike = {
  address_id: string;
  booked_num_bathrooms?: number | null;
  booked_num_bedrooms?: number | null;
  booked_num_other_rooms?: number | null;
  booked_other_room_types?: string[] | null;
  cleaning_standard: string | null;
  commercial_spaces?: unknown;
  estimated_duration_hours: number | null;
  is_recurring: boolean;
  prefer_same_cleaner?: boolean | null;
  preferred_cleaner_id?: string | null;
  property_condition: string | null;
  recently_moved: boolean | null;
  recurrence_pattern: string | null;
  service_category: string | null;
  service_type: string;
  special_attention_areas: string[] | null;
  special_instructions: string | null;
};

type AddOnRow = { add_on_id: string | null };

function petTypesFromNotes(notes: string | null): string[] {
  if (!notes) return [];
  const match = notes.match(/pets present\s*\(([^)]+)\)/i);
  if (!match?.[1]) return [];
  return match[1]
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function hasPetsFromNotes(notes: string | null): boolean | null {
  if (!notes) return null;
  if (/pets present/i.test(notes)) return true;
  if (/no pets/i.test(notes)) return false;
  return null;
}

/**
 * Seed an admin/customer rebook draft from an existing booking.
 * Never copies payment fields — checkout always creates a fresh SetupIntent.
 */
export function draftFromBooking(
  booking: BookingLike,
  addOns: AddOnRow[] = [],
): Partial<BookingDraft> {
  const service = SERVICES.find((item) => item.value === booking.service_type);
  const allowedAddOns = new Set(
    SERVICE_ADD_ONS.filter(
      (addOn) =>
        !addOn.categories ||
        (service && addOn.categories.includes(service.category)),
    ).map((addOn) => addOn.id),
  );
  const notes = booking.special_instructions ?? "";
  const hasPets = hasPetsFromNotes(notes);
  const recurrence =
    booking.recurrence_pattern === "weekly" ||
    booking.recurrence_pattern === "fortnightly" ||
    booking.recurrence_pattern === "monthly" ||
    booking.recurrence_pattern === "custom"
      ? booking.recurrence_pattern
      : null;

  return {
    addressId: booking.address_id,
    alternateTimes: [],
    cleaningStandard: (booking.cleaning_standard as CleaningStandard | null) ?? null,
    customRecurrenceDates: [],
    estimatedDurationHours:
      booking.estimated_duration_hours != null
        ? Number(booking.estimated_duration_hours)
        : null,
    frequencyChosen: true,
    guestAddress: null,
    hasPets,
    isRecurring: Boolean(booking.is_recurring),
    numBathrooms: booking.booked_num_bathrooms ?? null,
    numBedrooms: booking.booked_num_bedrooms ?? null,
    officeSpaces: Array.isArray(booking.commercial_spaces)
      ? (booking.commercial_spaces as BookingDraft["officeSpaces"])
      : [],
    otherRoomTypes: Array.isArray(booking.booked_other_room_types)
      ? booking.booked_other_room_types
      : [],
    petTypes: petTypesFromNotes(notes),
    preferSameCleaner: Boolean(
      booking.prefer_same_cleaner || booking.preferred_cleaner_id,
    ),
    preferredCleanerId: booking.preferred_cleaner_id ?? null,
    propertyCondition: booking.property_condition as BookingDraft["propertyCondition"],
    recentlyMoved: booking.recently_moved,
    rebookCleanerChoice: booking.preferred_cleaner_id ? "same" : null,
    recurrencePattern: recurrence,
    scheduledDate: "",
    scheduledTime: "",
    selectedAddOns: addOns
      .map((row) => row.add_on_id)
      .filter((id): id is string => Boolean(id && allowedAddOns.has(id))),
    serviceCategory:
      (booking.service_category as BookingDraft["serviceCategory"]) ??
      service?.category ??
      null,
    serviceType: booking.service_type as ServiceType,
    specialAttentionAreas: booking.special_attention_areas ?? [],
    specialInstructions: notes,
  };
}
