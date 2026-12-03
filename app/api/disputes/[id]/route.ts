import { NextResponse } from "next/server";
import { z } from "zod";

import { caseView, DISPUTE_CASE_COLUMNS } from "@/lib/disputes/case-view";
import { alertAdmins } from "@/lib/notifications/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

async function ownCase(request: Request, id: string) {
  const { user } = await getRequestUser(request);
  if (!user) return { error: NextResponse.json({ error: "Authentication required" }, { status: 401 }) };
  const admin = createAdminClient();
  const { data } = await admin
    .from("disputes")
    .select(`${DISPUTE_CASE_COLUMNS},raised_by`)
    .eq("id", id)
    .maybeSingle();
  if (!data || (data as { raised_by: string }).raised_by !== user.id) {
    return { error: NextResponse.json({ error: "Case not found." }, { status: 404 }) };
  }
  return { admin, row: data };
}

/** One case for the tracker. */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const loaded = await ownCase(request, params.id);
  if ("error" in loaded) return loaded.error;
  return NextResponse.json({ case: caseView(loaded.row) });
}

const schema = z.union([
  z.object({ reply: z.string().trim().min(2).max(3000) }),
  z.object({ offer: z.enum(["accept", "decline"]) }),
]);

/** The customer answers support's question, or accepts/declines an offer. */
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Write a reply first." }, { status: 400 });
  }
  const loaded = await ownCase(request, params.id);
  if ("error" in loaded) return loaded.error;
  const { admin, row } = loaded;
  const current = caseView(row);
  const now = new Date().toISOString();

  if ("reply" in parsed.data) {
    if (current.stage === "resolved") {
      return NextResponse.json({ error: "This case is closed." }, { status: 409 });
    }
    const { error } = await admin
      .from("disputes")
      .update({ customer_replied_at: now, customer_reply: parsed.data.reply })
      .eq("id", params.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    await alertAdmins(
      "dispute_reply",
      `Customer replied on ${current.reference}`,
      parsed.data.reply.slice(0, 500),
      { booking_id: current.bookingId, dispute_id: params.id },
    ).catch(() => undefined);
  } else {
    if (current.stage !== "resolution_offered") {
      return NextResponse.json({ error: "There is no offer waiting." }, { status: 409 });
    }
    const accepted = parsed.data.offer === "accept";
    const { error } = await admin
      .from("disputes")
      .update({ resolution_offer_status: accepted ? "accepted" : "declined" })
      .eq("id", params.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    await alertAdmins(
      "dispute_offer_answered",
      `Customer ${accepted ? "accepted" : "declined"} the offer on ${current.reference}`,
      current.resolutionOffer ?? "",
      { booking_id: current.bookingId, dispute_id: params.id },
    ).catch(() => undefined);
  }

  const { data: fresh } = await admin
    .from("disputes")
    .select(DISPUTE_CASE_COLUMNS)
    .eq("id", params.id)
    .single();
  return NextResponse.json({ case: caseView(fresh) });
}
