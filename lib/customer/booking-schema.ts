import { z } from "zod";
import { bookingDurationSchema } from "@/lib/bookings/duration";
import { MAX_CUSTOM_FUTURE_VISITS } from "@/lib/bookings/custom-visit-dates";

const serviceType = z.enum([
  "regular",
  "one_off",
  "same_day",
  "deep_clean",
  "end_of_tenancy",
  "move_in",
  "move_out",
  "airbnb_turnover",
  "holiday_let",
  "serviced_accommodation",
  "office",
  "retail_hospitality",
  "educational_facility",
  "communal_area",
  "window_cleaning",
  "pregnancy_support",
  "postpartum",
  "illness_recovery",
  "post_injury",
  "hospital_discharge",
  "bereavement_support",
]);

const serviceCategory = z.enum([
  "residential",
  "moving_home",
  "commercial",
  "short_term_rental",
  "recovery",
  "exterior",
]);

const cleaningStandard = z.enum(["essential", "enhanced", "comprehensive"]);

export const customVisitDatesSchema = z.array(z.string().date())
  .max(MAX_CUSTOM_FUTURE_VISITS, `Choose up to ${MAX_CUSTOM_FUTURE_VISITS} later visits.`).default([]);

export const bookingDraftSchema = z.object({
  addressId: z.string().uuid(),
  /** Resume token of the draft being completed, when continuing one. */
  resumeToken: z.string().trim().max(128).optional(),
  guestAddress: z
    .object({
      address_line_1: z.string().trim().min(1),
      address_line_2: z.string().trim().nullable(),
      city: z.string().trim().min(1),
      label: z.string().trim().nullable(),
      latitude: z.number().nullable(),
      longitude: z.number().nullable(),
      num_bathrooms: z.number().int().min(0),
      num_bedrooms: z.number().int().min(0),
      num_other_rooms: z.number().int().min(0).default(0),
      postcode: z.string().trim().min(1),
      property_type: z.enum(["house", "flat", "office", "other"]),
      special_requirements: z.string().trim().nullable(),
    })
    .nullable()
    .optional(),
  cleaningStandard,
  isRecurring: z.boolean(),
  preferSameCleaner: z.boolean(),
  preferredCleanerId: z.string().uuid().nullable().optional(),
  promoCode: z.string().trim().max(40),
  propertyCondition: z
    .enum(["maintained", "extra_attention", "neglected"])
    .nullable()
    .default(null),
  recurrencePattern: z
    .enum(["weekly", "fortnightly", "monthly", "custom"])
    .nullable(),
  customRecurrenceDates: customVisitDatesSchema,
  recommendationOutcome: z
    .enum(["not_shown", "accepted", "overridden", "auto_applied"])
    .default("not_shown"),
  recommendedCleaningStandard: cleaningStandard.nullable().default(null),
  recommendedServiceType: serviceType.nullable().default(null),
  recentlyMoved: z.boolean().nullable().default(null),
  keysPolicy: z.enum(["with_cleaner", "key_box"]).nullable().default(null),
  hasPets: z.boolean().nullable().default(null),
  petTypes: z
    .array(z.string().trim().min(1))
    .max(8, "Please choose up to 8 pet types.")
    .default([]),
  scheduledDate: z.string().date(),
  scheduledTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  alternateTimes: z
    .array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
    .max(6, "Please choose up to 7 time slots (one preferred, plus alternatives).")
    .default([]),
  estimatedDurationHours: bookingDurationSchema,
  /** Draft room counts from the rooms step, preferred over saved address for pricing. */
  numBedrooms: z.number().int().min(0).nullable().optional(),
  numBathrooms: z.number().int().min(0).nullable().optional(),
  otherRoomTypes: z.array(z.string().trim().min(1)).max(20).default([]),
  selectedAddOns: z.array(z.string().trim().min(1)).default([]),
  serviceCategory,
  serviceType,
  specialAttentionAreas: z.array(z.string().trim().min(1)).default([]),
  specialInstructions: z
    .string()
    .trim()
    // 2,000 typed characters plus the pets / backup-times lines composeBookingNotes adds.
    .max(2600, "Please keep special instructions under 2,000 characters."),
  officeSpaces: z
    .array(
      z.object({
        customLabel: z.string().trim().max(80).optional(),
        quantity: z.number().int().min(0).max(50),
        size: z.enum(["small", "medium", "large", "not_sure"]),
        spaceType: z.enum([
          "office_work_area",
          "meeting_room",
          "toilet",
          "kitchen",
          "reception",
          "corridor",
          "custom",
        ]),
      }),
    )
    .default([]),
  /** Existing Stripe PaymentMethod on the customer, reuse at checkout. */
  paymentMethodId: z.string().min(1).optional(),
});

export const createBookingSchema = bookingDraftSchema.extend({
  /** Stripe SetupIntent id, card saved at book; hold happens later. */
  setupIntentId: z.string().min(1),
});
