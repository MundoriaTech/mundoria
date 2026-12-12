import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { CleanerShell } from "@/components/cleaner/cleaner-shell";
import { OnboardingWizard } from "@/components/cleaner/onboarding-wizard";
import { ActionError } from "@/components/shared/action-error";
import { getCleanerContext } from "@/lib/cleaner/server";
import { getRecordedSkillsPass } from "@/lib/cleaner/skills-exam-attempts";
import { dashboardForRole } from "@/lib/auth/redirects";
import { buildPrivateMetadata } from "@/lib/seo/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerClient } from "@/lib/supabase/server";
import { isUserRole, type Profile } from "@/types/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = buildPrivateMetadata("Cleaner");

export default async function CleanerLayout({ children }: { children: React.ReactNode }) {
  const supabase=createServerClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) redirect("/login/cleaner");
  let context=await getCleanerContext(supabase,user.id);
  if (context.profile?.role === "cleaner" && !context.cleanerProfile) {
    await createAdminClient()
      .from("cleaner_profiles")
      .upsert({ id: user.id }, { onConflict: "id" });
    context = await getCleanerContext(supabase, user.id);
  }
  if (context.profile && isUserRole(context.profile.role) && context.profile.role !== "cleaner") {
    redirect(dashboardForRole(context.profile.role));
  }
  if (context.profile?.role !== "cleaner" || !context.cleanerProfile) {
    return (
      <main className="mx-auto max-w-lg space-y-4 px-5 py-12">
        <ActionError title="Couldn’t load your cleaner account" message="Try opening your dashboard again. If this keeps happening, contact Mundoria support." />
        <div className="flex flex-wrap gap-4 text-sm font-semibold text-[#312c79]">
          <a className="underline" href="/cleaner/dashboard">Try again</a>
          <a className="underline" href="/help/article/contact-mundoria-cleaner">Contact support</a>
        </div>
      </main>
    );
  }
  if(!context.cleanerProfile.onboarding_complete) {
    const recordedPass = await getRecordedSkillsPass(createAdminClient(), user.id).catch(() => null);
    return (
      <OnboardingWizard
        cleaner={context.cleanerProfile}
        collectNationalInsurance={process.env.CLEANER_NATIONAL_INSURANCE_ENABLED === "true"}
        initialSkillsExamPass={Boolean(recordedPass)}
        profile={context.profile as Profile}
      />
    );
  }
  return <CleanerShell cleaner={context.cleanerProfile} profile={context.profile as Profile}>{children}</CleanerShell>;
}
