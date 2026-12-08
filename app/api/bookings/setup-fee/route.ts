import { NextResponse } from "next/server";

import { SETUP_FEE_PENCE, setupFeePenceFor } from "@/lib/bookings/setup-fee";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

/** Whether the next booking at this address pays the setup fee (display only; checkout decides). */
export async function GET(request: Request) {
  const { user } = await getRequestUser(request);
  const addressId = new URL(request.url).searchParams.get("addressId");
  // Guests have no saved addresses yet, so a first booking pays it.
  if (!user || !addressId) {
    return NextResponse.json({ setupFeePence: SETUP_FEE_PENCE });
  }
  const admin = createAdminClient();
  const { data: address } = await admin
    .from("addresses")
    .select("address_line_1,postcode")
    .eq("id", addressId)
    .eq("customer_id", user.id)
    .maybeSingle();
  if (!address) return NextResponse.json({ setupFeePence: SETUP_FEE_PENCE });
  return NextResponse.json({
    setupFeePence: await setupFeePenceFor(admin, user.id, address),
  });
}
