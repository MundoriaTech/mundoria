import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin/auth";
import { getCustomSeriesDates, saveCustomSeriesDates, SeriesDatesConflict } from "@/lib/admin/custom-series-dates";
import { MAX_CUSTOM_FUTURE_VISITS } from "@/lib/bookings/custom-visit-dates";

export const maxDuration = 120;

const inputSchema = z.object({
  dates: z.array(z.string().date()).max(MAX_CUSTOM_FUTURE_VISITS),
  reason: z.string().trim().min(3).max(500),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
});
const seriesId = z.string().uuid();

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  if (!(await requireAdmin())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!seriesId.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid series ID." }, { status: 400 });
  }
  try {
    return NextResponse.json(await getCustomSeriesDates(params.id));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Couldn’t load these dates." }, { status: 400 });
  }
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const input = inputSchema.safeParse(await request.json().catch(() => null));
  if (!seriesId.safeParse(params.id).success || !input.success) {
    return NextResponse.json({ error: "Choose valid dates and enter a reason before saving." }, { status: 400 });
  }
  try {
    await saveCustomSeriesDates({ ...input.data, adminId: auth.user.id, rootId: params.id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Couldn’t save these dates." },
      { status: error instanceof SeriesDatesConflict ? 409 : 400 },
    );
  }
}
