import { NextResponse } from "next/server";

import { signInvoiceLink } from "@/lib/invoices/invoice-link";
import { receiptAvailable } from "@/lib/customer/receipt";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

export const dynamic = "force-dynamic";

/** App: a 10-minute link to this booking's invoice PDF, to open in the browser. */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Sign in to download your invoice." }, { status: 401 });

  const { data: booking } = await createAdminClient()
    .from("bookings")
    .select("id,status")
    .eq("id", params.id)
    .eq("customer_id", user.id)
    .maybeSingle();
  if (!booking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  if (!receiptAvailable(booking)) {
    return NextResponse.json({ error: "Your invoice is available once the clean is completed." }, { status: 409 });
  }

  const token = signInvoiceLink(booking.id, user.id);
  if (!token) return NextResponse.json({ error: "Invoices can't be downloaded right now." }, { status: 503 });
  const origin = process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(request.url).origin;
  const url = new URL(`/api/bookings/${booking.id}/invoice`, origin);
  url.searchParams.set("t", token);
  return NextResponse.json({ url: url.toString() });
}
