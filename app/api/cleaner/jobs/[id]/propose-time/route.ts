import { NextResponse } from "next/server";
import { z } from "zod";

import { proposeTime } from "@/lib/bookings/time-proposals";
import { getRequestUser } from "@/lib/supabase/request-client";

const schema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().trim().max(500).optional(),
  time: z.string().regex(/^\d{2}:\d{2}$/),
});

/** The cleaner can't make the requested time and suggests another one. */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose a date and time." }, { status: 400 });
  }
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await proposeTime({ bookingId: params.id, cleanerId: user.id, ...parsed.data });
    return NextResponse.json({ ...result, success: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to suggest a time." },
      { status: 400 },
    );
  }
}
