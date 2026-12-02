import { NextResponse } from "next/server";
import { z } from "zod";

import { decideProposal, pendingProposal } from "@/lib/bookings/time-proposals";
import { getRequestUser } from "@/lib/supabase/request-client";

/** A time a cleaner suggested for this booking, if one is waiting. */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  return NextResponse.json({ proposal: await pendingProposal(params.id, user.id) });
}

const schema = z.object({ decision: z.enum(["accept", "decline"]) });

/** Accept the suggested time or keep looking for the original one. */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Accept or decline the suggestion." }, { status: 400 });
  }
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  try {
    const result = await decideProposal({
      bookingId: params.id,
      customerId: user.id,
      decision: parsed.data.decision,
    });
    return NextResponse.json({ ...result, success: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to answer." },
      { status: 400 },
    );
  }
}
