import { getRequestUser } from "@/lib/supabase/request-client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { requestCleanerChange } from "@/lib/bookings/series-actions";

const schema = z.object({
  note: z.string().trim().max(1000).optional(),
  reasons: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
  scope: z.enum(["visit", "series"]).default("visit"),
});

/**
 * Ask for a different cleaner. Switches straight away while the cleaner
 * hasn't accepted; after that it goes to support as a request.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Check your request." }, { status: 400 });
  }
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  try {
    const result = await requestCleanerChange({
      bookingId: params.id,
      customerId: user.id,
      ...parsed.data,
    });
    return NextResponse.json({ ...result, success: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to change cleaner." },
      { status: 400 },
    );
  }
}
