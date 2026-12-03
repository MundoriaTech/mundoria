import { getRequestUser } from "@/lib/supabase/request-client";
import { NextResponse } from "next/server";

import { skipVisit } from "@/lib/bookings/series-actions";

/** Skip one visit of a regular clean; the routine carries on. */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  try {
    const result = await skipVisit({ bookingId: params.id, customerId: user.id });
    return NextResponse.json({ ...result, success: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to skip this visit." },
      { status: 400 },
    );
  }
}
