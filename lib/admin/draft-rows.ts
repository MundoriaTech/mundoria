import type { AdminDraftRow } from "@/components/admin/customer-drafts-panel";
import { bookingDraftResumeUrl } from "@/lib/bookings/drafts";
import { bookingServiceName, SERVICE_ADD_ONS, serviceDefinition } from "@/lib/customer/services";
import type { BookingDraft } from "@/types/customer";

type DraftRecord = {
  current_step?: string | null;
  draft?: unknown;
  id: string;
  prepared_by?: string | null;
  resume_token: string;
  updated_at: string;
};

/** A booking_drafts row as the admin edit form needs it (customer page and Unfinished bookings). */
export function toAdminDraftRow(row: DraftRecord): AdminDraftRow {
  const draft = (row.draft && typeof row.draft === "object" ? row.draft : {}) as Partial<BookingDraft>;
  let serviceLabel = "Service not chosen yet";
  let addOnOptions: AdminDraftRow["addOnOptions"] = [];
  if (draft.serviceType) {
    try {
      const service = serviceDefinition(draft.serviceType);
      serviceLabel = bookingServiceName({ is_recurring: Boolean(draft.isRecurring), service_type: draft.serviceType });
      addOnOptions = SERVICE_ADD_ONS.filter(
        (addOn) => !addOn.categories || addOn.categories.includes(service.category),
      ).map((addOn) => ({ id: addOn.id, label: addOn.label }));
    } catch {
      serviceLabel = String(draft.serviceType).replaceAll("_", " ");
    }
  }
  const pattern = draft.recurrencePattern;
  return {
    addOnOptions,
    id: row.id,
    preparedByAdmin: Boolean(row.prepared_by),
    resumeUrl: bookingDraftResumeUrl(row.resume_token),
    serviceLabel,
    step: String(row.current_step ?? "start"),
    updatedAt: row.updated_at,
    // Editable once it has a service, an address and a time. The address can
    // be a saved one (account) or the one a guest typed before signing up.
    values:
      draft.serviceType && (draft.addressId || draft.guestAddress) && draft.scheduledDate && draft.scheduledTime
        ? {
            addOns: draft.selectedAddOns ?? [],
            addressId: draft.addressId ?? "",
            guestAddress: draft.guestAddress
              ? {
                  addressLine1: draft.guestAddress.address_line_1,
                  city: draft.guestAddress.city,
                  postcode: draft.guestAddress.postcode,
                }
              : null,
            bathrooms: Number(draft.numBathrooms ?? 1),
            bedrooms: Number(draft.numBedrooms ?? 1),
            cleaningStandard: (draft.cleaningStandard ?? "enhanced") as NonNullable<
              AdminDraftRow["values"]
            >["cleaningStandard"],
            durationHours: Number(draft.estimatedDurationHours ?? 2),
            frequency:
              draft.isRecurring && (pattern === "weekly" || pattern === "fortnightly" || pattern === "monthly")
                ? pattern
                : "once",
            scheduledDate: draft.scheduledDate,
            scheduledTime: String(draft.scheduledTime).slice(0, 5),
            specialInstructions: draft.specialInstructions ?? "",
          }
        : null,
  };
}

/** A customer's saved addresses as select options. */
export function draftAddressOptions(
  addresses: Array<{ address_line_1?: string | null; id: string; postcode?: string | null }>,
) {
  return addresses.map((address) => ({
    id: address.id,
    label:
      address.postcode &&
      !String(address.address_line_1 ?? "").toUpperCase().includes(String(address.postcode).toUpperCase())
        ? `${address.address_line_1}, ${address.postcode}`
        : String(address.address_line_1 ?? ""),
  }));
}
