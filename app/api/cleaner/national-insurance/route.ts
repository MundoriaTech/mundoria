import { NextResponse } from "next/server";
import { z } from "zod";

import { isValidNiNumber, normaliseNiNumber } from "@/lib/cleaner/onboarding-compliance";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

const schema = z.object({ nationalInsuranceNumber: z.string().trim().max(32) });
const awaitingApproval = ["pending", "in_training"];
const saveError = "We couldn’t save your National Insurance number. Try again or contact Mundoria support.";

export async function POST(request: Request) {
  const { supabase, user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Sign in to your cleaner account and try again." }, { status: 401 });
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "Send the National Insurance number as JSON." }, { status: 415 });
  }

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !isValidNiNumber(parsed.data.nationalInsuranceNumber)) {
    return NextResponse.json({ error: "Enter a valid National Insurance number." }, { status: 400 });
  }
  const number = normaliseNiNumber(parsed.data.nationalInsuranceNumber);

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", user.id)
    .eq("role", "cleaner")
    .is("closed_at", null)
    .maybeSingle();
  if (profileError) return NextResponse.json({ error: saveError }, { status: 500 });
  if (!profile) return NextResponse.json({ error: "This is available to cleaner applicants." }, { status: 403 });

  const admin = createAdminClient();
  const { data: application, error: applicationError } = await admin
    .from("cleaner_profiles")
    .select("national_insurance_number")
    .eq("id", user.id)
    .eq("onboarding_complete", true)
    .in("status", awaitingApproval)
    .maybeSingle();
  if (applicationError) return NextResponse.json({ error: saveError }, { status: 500 });
  if (!application) {
    return NextResponse.json({ error: "This is available while your submitted application is under review." }, { status: 409 });
  }

  const previousNumber: string | null = application.national_insurance_number;
  if (previousNumber?.trim()) {
    if (previousNumber === number) return NextResponse.json({ success: true });
    return NextResponse.json(
      { error: "Your National Insurance number is already on file. Contact Mundoria support to correct it." },
      { status: 409 },
    );
  }

  // Match the previous value so concurrent requests cannot overwrite a number already saved.
  const update = admin.from("cleaner_profiles")
    .update({ national_insurance_number: number })
    .eq("id", user.id)
    .eq("onboarding_complete", true)
    .in("status", awaitingApproval);
  const { data: saved, error: updateError } = await (
    previousNumber === null
      ? update.is("national_insurance_number", null)
      : update.eq("national_insurance_number", previousNumber)
  ).select("id").maybeSingle();

  if (updateError?.code === "23505") {
    return NextResponse.json(
      { error: "We couldn’t save this number. Check it and contact Mundoria support if the problem continues." },
      { status: 409 },
    );
  }
  if (updateError) return NextResponse.json({ error: saveError }, { status: 500 });
  if (!saved) {
    return NextResponse.json({ error: "Your application has changed. Refresh the page to check its status." }, { status: 409 });
  }
  return NextResponse.json({ success: true });
}
