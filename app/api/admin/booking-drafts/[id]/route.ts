import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { buildAppAuthLink, resolveAppUrl } from "@/lib/auth/send-auth-link-email";
import { bookingDraftResumeUrl } from "@/lib/bookings/drafts";
import { bookingDurationSchema } from "@/lib/bookings/duration";
import { stampPreparedSchedule } from "@/lib/bookings/prepared-booking";
import { bookingServiceName, SERVICE_ADD_ONS, serviceDefinition } from "@/lib/customer/services";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { bookingStartUtc } from "@/lib/payments/uk-schedule";
import type { BookingDraft, ServiceType } from "@/types/customer";

const schema = z.object({
  addOns: z.array(z.string().min(1)).max(20),
  /** Saved address (account customers); guests edit what they typed instead. */
  addressId: z.string().uuid().optional().or(z.literal("")),
  bathrooms: z.number().int().min(0).max(20),
  bedrooms: z.number().int().min(0).max(20),
  cleaningStandard: z.enum(["essential", "enhanced", "comprehensive"]),
  durationHours: bookingDurationSchema.multipleOf(0.5),
  frequency: z.enum(["once", "weekly", "fortnightly", "monthly"]),
  guestAddress: z
    .object({
      addressLine1: z.string().trim().min(1, "Enter the address."),
      city: z.string().trim().min(1, "Enter the town or city."),
      postcode: z.string().trim().min(3, "Enter the postcode."),
    })
    .nullable()
    .optional(),
  /** Email the customer the updated "ready to confirm" link. */
  notify: z.boolean(),
  scheduledDate: z.string().date("Choose a valid date."),
  scheduledTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a start time."),
  specialInstructions: z.string().trim().max(2000),
});

/**
 * Change an unfinished booking (a draft the customer hasn't paid for yet,
 * including one an admin prepared). Nothing is charged, so no price or card
 * checks: the customer sees the new details and price at checkout.
 */
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the details." }, { status: 400 });
  }
  const input = parsed.data;
  const admin = auth.admin;

  const { data: row } = await admin
    .from("booking_drafts")
    .select("id,email,user_id,draft,resume_token,completed_at")
    .eq("id", params.id)
    .maybeSingle();
  if (!row) return NextResponse.json({ error: "Unfinished booking not found." }, { status: 404 });
  if (row.completed_at) {
    return NextResponse.json(
      { error: "This one is closed (booked, replaced or expired). Edit the booking itself, or prepare a new one." },
      { status: 400 },
    );
  }
  // Same rule as preparing a booking from scratch: any future start,
  // including inside 24 hours; only the past is refused.
  const start = bookingStartUtc(input.scheduledDate, input.scheduledTime);
  if (!start || start.getTime() <= Date.now()) {
    return NextResponse.json({ error: "Choose a date and time in the future." }, { status: 400 });
  }

  const current = (row.draft ?? {}) as Partial<BookingDraft>;
  const serviceType = current.serviceType as ServiceType | undefined;
  if (!serviceType) return NextResponse.json({ error: "This booking has no service chosen yet." }, { status: 400 });

  // Account customers: one of their saved addresses. Guests (no account
  // yet): the address they typed into the booking form, kept on the draft.
  type DraftAddress = { address_line_1: string | null; city: string | null; id: string; postcode: string | null };
  let address: DraftAddress | null = null;
  let guestAddress = current.guestAddress ?? null;
  if (row.user_id) {
    if (!input.addressId) {
      return NextResponse.json({ error: "Choose one of the customer's saved addresses." }, { status: 400 });
    }
    const { data } = await admin
      .from("addresses")
      .select("id,address_line_1,city,postcode")
      .eq("id", input.addressId)
      .eq("customer_id", row.user_id)
      .maybeSingle();
    if (!data) return NextResponse.json({ error: "Choose one of the customer's saved addresses." }, { status: 400 });
    address = data as DraftAddress;
  } else {
    if (!input.guestAddress) {
      return NextResponse.json({ error: "Enter the customer's address." }, { status: 400 });
    }
    guestAddress = {
      address_line_1: input.guestAddress.addressLine1,
      address_line_2: current.guestAddress?.address_line_2 ?? null,
      city: input.guestAddress.city,
      label: current.guestAddress?.label ?? null,
      latitude: current.guestAddress?.latitude ?? null,
      longitude: current.guestAddress?.longitude ?? null,
      num_bathrooms: input.bathrooms,
      num_bedrooms: input.bedrooms,
      num_other_rooms: current.guestAddress?.num_other_rooms ?? 0,
      postcode: input.guestAddress.postcode.toUpperCase(),
      property_type: current.guestAddress?.property_type ?? "house",
      special_requirements: current.guestAddress?.special_requirements ?? null,
    };
  }
  const category = serviceDefinition(serviceType).category;
  const allowed = new Set(
    SERVICE_ADD_ONS.filter((addOn) => !addOn.categories || addOn.categories.includes(category)).map((addOn) => addOn.id),
  );

  const recurring = input.frequency !== "once";
  const draft: Partial<BookingDraft> = {
    ...current,
    addressId: address ? (address.id as string) : null,
    guestAddress,
    cleaningStandard: input.cleaningStandard,
    estimatedDurationHours: input.durationHours,
    frequencyChosen: true,
    isRecurring: recurring,
    numBathrooms: input.bathrooms,
    numBedrooms: input.bedrooms,
    preferSameCleaner: recurring ? (current.preferSameCleaner ?? true) : false,
    recurrencePattern: input.frequency === "once" ? null : input.frequency,
    scheduledDate: input.scheduledDate,
    scheduledTime: input.scheduledTime,
    selectedAddOns: input.addOns.filter((id) => allowed.has(id)),
    specialInstructions: input.specialInstructions,
  };
  const now = new Date().toISOString();
  const { error } = await admin
    .from("booking_drafts")
    .update({ current_step: "checkout", draft: stampPreparedSchedule(draft), prepared_at: now, prepared_by: auth.user.id, updated_at: now })
    .eq("id", row.id)
    .is("completed_at", null);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await logAdminAction({
    action: "edit_booking_draft",
    adminId: auth.user.id,
    entityId: row.user_id,
    entityType: "customer",
    metadata: { draftId: row.id, notified: input.notify },
    reason: "Edited an unfinished booking",
  });

  const bookingUrl = bookingDraftResumeUrl(row.resume_token as string);
  let emailSent = false;
  if (input.notify && row.email) {
    const appUrl = resolveAppUrl(request);
    const emailData = {
      address: address
        ? [address.address_line_1, address.postcode].filter(Boolean).join(", ")
        : [guestAddress?.address_line_1, guestAddress?.city, guestAddress?.postcode].filter(Boolean).join(", "),
      appUrl,
      bookingUrl,
      firstName: undefined as string | undefined,
      scheduledDate: new Date(`${input.scheduledDate}T12:00:00`).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        weekday: "long",
      }),
      scheduledTime: input.scheduledTime,
      serviceName: bookingServiceName({ is_recurring: recurring, service_type: serviceType }),
    };
    const { data: profile } = row.user_id
      ? await admin.from("profiles").select("full_name").eq("id", row.user_id).maybeSingle()
      : { data: null };
    emailData.firstName = profile?.full_name?.trim().split(/\s+/)[0];
    // Someone who has never signed in sets a password first, then lands on the booking.
    const { data: authUser } = row.user_id ? await admin.auth.admin.getUserById(row.user_id) : { data: null };
    if (authUser?.user && !authUser.user.last_sign_in_at) {
      const { data: link } = await admin.auth.admin.generateLink({
        email: row.email,
        options: { redirectTo: `${appUrl}/update-password` },
        type: "recovery",
      });
      const hashedToken = link?.properties?.hashed_token;
      if (hashedToken) {
        const after = new URL(bookingUrl).pathname + new URL(bookingUrl).search;
        const setPasswordUrl = new URL(
          buildAppAuthLink({ appUrl, hashedToken, redirectTo: `${appUrl}/update-password`, type: "recovery" }),
        );
        setPasswordUrl.searchParams.set("next", `/update-password?next=${encodeURIComponent(after)}`);
        emailSent = await sendBrandedEmail({
          data: { ...emailData, setPasswordUrl: setPasswordUrl.toString() },
          template: "customer.account_created",
          to: row.email,
        }).catch(() => false);
      }
    } else {
      emailSent = await sendBrandedEmail({
        data: emailData,
        template: "customer.booking_prepared",
        to: row.email,
      }).catch(() => false);
    }
  }

  return NextResponse.json({ bookingUrl, emailSent, success: true });
}
