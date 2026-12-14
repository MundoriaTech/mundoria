import { NextResponse } from "next/server";
import { getTrustpilotReviews } from "@/lib/trustpilot/reviews";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ reviews: await getTrustpilotReviews() }, {
    headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow, noarchive" },
  });
}
