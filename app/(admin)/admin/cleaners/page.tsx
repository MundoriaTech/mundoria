import Link from "next/link";

import { CleanersTable } from "@/components/admin/cleaners-table";
import { loadDormantApplicants } from "@/lib/admin/dormant-cleaners";
import { loadQuizPassIds } from "@/lib/cleaner/skills-exam-attempts";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminCleaner } from "@/types/admin";

export default async function AdminCleanersPage() {
  const admin = createAdminClient();
  const [{ data: profiles }, { data: areas }, quizPassIds] = await Promise.all([
    fetchAllRows((from, to) =>
      admin
        .from("profiles")
        .select("id,full_name,email,phone,avatar_url,created_at,cleaner_profiles!cleaner_profiles_id_fkey(*)")
        .eq("role", "cleaner")
        .order("created_at", { ascending: false })
        .range(from, to),
    ),
    fetchAllRows((from, to) =>
      admin
        .from("cleaner_working_areas")
        .select("cleaner_id,postcode_prefix")
        .order("cleaner_id")
        .range(from, to),
    ),
    loadQuizPassIds(admin).catch(() => null),
  ]);
  const workingAreas: Record<string, string[]> = {};
  (areas ?? []).forEach((area) => {
    if (!workingAreas[area.cleaner_id]) workingAreas[area.cleaner_id] = [];
    if (area.postcode_prefix) workingAreas[area.cleaner_id].push(area.postcode_prefix);
  });
  const applicants = (profiles ?? []).map((profile) => ({
    ...profile,
    cleaner_profiles: Array.isArray(profile.cleaner_profiles)
      ? profile.cleaner_profiles[0] ?? null
      : profile.cleaner_profiles,
  }));
  const dormantIds = await loadDormantApplicants(admin, applicants).catch(() => null);
  const cleaners: AdminCleaner[] = applicants.map(({ cleaner_profiles: cleaner, ...profile }) => ({
    ...profile,
    cleaner_profiles: cleaner ? {
      interview_scheduled_at: cleaner.interview_scheduled_at,
      interview_status: cleaner.interview_status,
      info_accuracy_confirmed_at: cleaner.info_accuracy_confirmed_at,
      onboarding_complete: cleaner.onboarding_complete,
      skills_exam_passed: Boolean(cleaner.skills_exam_passed || quizPassIds?.has(profile.id)),
      rating: cleaner.rating,
      status: cleaner.status,
      total_jobs: cleaner.total_jobs,
    } : null,
  }));
  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap justify-end gap-x-5 gap-y-2">
        <Link className="text-sm font-semibold text-[#524096] hover:underline" href="/admin/cleaners/calls">
          Onboarding calls
        </Link>
        <Link
          className="text-sm font-semibold text-[#524096] hover:underline"
          href="/admin/cleaners/pipeline"
        >
          Open pipeline board
        </Link>
      </div>
      {!quizPassIds ? (
        <p role="status" className="text-sm text-amber-800">Quiz history is unavailable. Only submitted quiz results are shown.</p>
      ) : null}
      <CleanersTable cleaners={cleaners} dormantIds={dormantIds} workingAreas={workingAreas} />
    </div>
  );
}
