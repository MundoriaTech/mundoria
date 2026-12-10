import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

/**
 * Regular cleaning only: charged once per address, on the first regular
 * clean there (one-off cleans never pay it), at £3.75 for every hour on site,
 * the free gift hour included.
 */
export const SETUP_FEE_PER_HOUR_PENCE = 375;
export const SETUP_FEE_LABEL = "Setup fee";

export function setupFeeForHours(hours: number | null | undefined) {
  const h = Number(hours ?? 0);
  if (!Number.isFinite(h) || h <= 0) return 0;
  return Math.round(h * SETUP_FEE_PER_HOUR_PENCE);
}

/**
 * One key per real address, so re-adding the same address as a new row
 * doesn't skip the fee. Must match the SQL backfill in
 * 20261208120000_address_setup_fee.sql.
 */
export function addressSetupKey(address: {
  address_line_1?: string | null;
  postcode?: string | null;
}) {
  const clean = (value: string | null | undefined) =>
    (value ?? "").replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  return `${clean(address.postcode)}|${clean(address.address_line_1)}`;
}

/**
 * True when the next booking at this address should pay the setup fee: no
 * setup on record, or the booking that paid it was cancelled before any
 * charge was taken.
 */
export async function setupFeeDue(
  admin: AdminClient,
  customerId: string,
  address: { address_line_1?: string | null; postcode?: string | null },
) {
  const { data: setup, error } = await admin
    .from("address_setups")
    .select("booking_id")
    .eq("customer_id", customerId)
    .eq("address_key", addressSetupKey(address))
    .maybeSingle();
  // Before the migration is applied, never charge.
  if (error) return false;
  if (!setup) return true;
  if (!setup.booking_id) return false;
  const { data: booking } = await admin
    .from("bookings")
    .select("status,payment_status")
    .eq("id", setup.booking_id)
    .maybeSingle();
  if (!booking) return false;
  return booking.status === "cancelled" && booking.payment_status !== "released";
}

/** Only regular (recurring) cleans pay the setup fee; one-offs never do. */
export function setupFeeAppliesTo(booking: { isRecurring: boolean }) {
  return booking.isRecurring;
}

export async function setupFeePenceFor(
  admin: AdminClient,
  customerId: string,
  address: { address_line_1?: string | null; postcode?: string | null },
  siteHours: number,
  isRecurring: boolean,
) {
  if (!setupFeeAppliesTo({ isRecurring })) return 0;
  return (await setupFeeDue(admin, customerId, address))
    ? setupFeeForHours(siteHours)
    : 0;
}

/** The booking carrying the fee now holds this address's setup. */
export async function recordAddressSetup(
  admin: AdminClient,
  {
    address,
    bookingId,
    customerId,
  }: {
    address: { address_line_1?: string | null; postcode?: string | null };
    bookingId: string;
    customerId: string;
  },
) {
  await admin.from("address_setups").upsert(
    {
      address_key: addressSetupKey(address),
      booking_id: bookingId,
      created_at: new Date().toISOString(),
      customer_id: customerId,
    },
    { onConflict: "customer_id,address_key" },
  );
}

/** Ending a regular clean: the next booking at this address pays the fee again. */
export async function resetAddressSetup(admin: AdminClient, bookingId: string) {
  const { data: booking } = await admin
    .from("bookings")
    .select("customer_id,address:addresses(address_line_1,postcode)")
    .eq("id", bookingId)
    .maybeSingle();
  const address = Array.isArray(booking?.address) ? booking?.address[0] : booking?.address;
  if (!booking?.customer_id || !address) return;
  await admin
    .from("address_setups")
    .delete()
    .eq("customer_id", booking.customer_id as string)
    .eq("address_key", addressSetupKey(address as { address_line_1?: string | null; postcode?: string | null }));
}
