import { NextResponse } from "next/server";
import { z } from "zod";

import { completeCustomerRestore } from "@/lib/bookings/payment-retry";
import { getRequestUser } from "@/lib/supabase/request-client";

const schema = z.object({ intentId: z.string().startsWith("pi_").max(255) });

/** Customer: their hold is approved, bring the booking back. */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  try {
    const result = await completeCustomerRestore({
      bookingId: params.id,
      customerId: user.id,
      intentId: parsed.data.intentId,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Couldn't restore the booking." },
      { status: 400 },
    );
  }
}
