import { NextResponse } from "next/server";
import { z } from "zod";

import { startCustomerRestore } from "@/lib/bookings/payment-retry";
import { getRequestUser } from "@/lib/supabase/request-client";

const schema = z.object({
  paymentMethodId: z.string().startsWith("pm_").max(255).nullable().optional(),
});

/** Customer: start the payment hold that restores a booking cancelled for payment. */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  try {
    const result = await startCustomerRestore({
      bookingId: params.id,
      customerId: user.id,
      paymentMethodId: parsed.data.paymentMethodId ?? null,
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Couldn't start the payment." },
      { status: 400 },
    );
  }
}
