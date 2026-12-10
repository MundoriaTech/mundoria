import { NextResponse } from "next/server";

import { SETUP_FEE_PER_HOUR_PENCE, setupFeeDue } from "@/lib/bookings/setup-fee";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

/**
 * Whether the next regular clean at this address pays the setup fee (one-offs
 * never do; the wizard checks that), and its hourly
 * rate (display only; checkout decides). The fee is the rate × hours on site.
 */
export async function GET(request: Request) {
  const { user } = await getRequestUser(request);
  const addressId = new URL(request.url).searchParams.get("addressId");
  const due = (value: boolean) =>
    NextResponse.json({ due: value, perHourPence: SETUP_FEE_PER_HOUR_PENCE });
  // Guests have no saved addresses yet, so a first booking pays it.
  if (!user || !addressId) return due(true);
  const admin = createAdminClient();
  const { data: address } = await admin
    .from("addresses")
    .select("address_line_1,postcode")
    .eq("id", addressId)
    .eq("customer_id", user.id)
    .maybeSingle();
  if (!address) return due(true);
  return due(await setupFeeDue(admin, user.id, address));
}
