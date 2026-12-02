import { getRequestUser } from "@/lib/supabase/request-client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { changeFrequency } from "@/lib/bookings/series-actions";

const schema = z.object({
  pattern: z.enum(["weekly", "fortnightly", "monthly"]),
});

/** Move a regular clean to a new frequency. */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose how often." }, { status: 400 });
  }
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  try {
    const result = await changeFrequency({
      bookingId: params.id,
      customerId: user.id,
      pattern: parsed.data.pattern,
    });
    return NextResponse.json({ ...result, success: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to change frequency." },
      { status: 400 },
    );
  }
}
