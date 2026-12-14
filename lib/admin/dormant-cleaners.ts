import { hasAnyDocument } from "@/lib/cleaner/document-urls";
import type { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

export const DORMANT_APPLICANT_DAYS = 60;

type Applicant = {
  id: string;
  created_at: string;
  cleaner_profiles: {
    status: string;
    onboarding_complete?: boolean | null;
    updated_at?: string | null;
    skills_exam_passed?: boolean | null;
    skills_exam_completed_at?: string | null;
    info_accuracy_confirmed_at?: string | null;
    interview_completed_at?: string | null;
    interview_scheduled_at?: string | null;
    headshot_url?: string | null;
    id_document_url?: string | null;
    right_to_work_document_url?: string | null;
    right_to_work_share_code?: string | null;
    dbs_document_url?: string | null;
    utr_document_url?: string | null;
    national_insurance_number?: string | null;
    insurance_certificate_url?: string | null;
    training_certificate_url?: string | null;
  } | null;
};

export function dormantApplicantCutoff(now = Date.now()) {
  return now - DORMANT_APPLICANT_DAYS * 86_400_000;
}

export function isDormantApplicantCandidate({ cleaner_profiles: cleaner, created_at }: Applicant, cutoff: number) {
  if (cleaner?.status !== "pending" || cleaner.skills_exam_passed) return false;

  const signedUpAt = Date.parse(created_at);
  if (!Number.isFinite(signedUpAt) || signedUpAt > cutoff) return false;

  const onboardingDates = [
    cleaner.skills_exam_completed_at,
    cleaner.info_accuracy_confirmed_at ?? (cleaner.onboarding_complete ? cleaner.updated_at : null),
    cleaner.interview_completed_at,
    cleaner.interview_scheduled_at,
  ];
  if (onboardingDates.some((value) => value && Date.parse(value) > cutoff)) return false;

  return ![
    cleaner.headshot_url,
    cleaner.id_document_url,
    cleaner.right_to_work_document_url,
    cleaner.right_to_work_share_code,
    cleaner.dbs_document_url,
    cleaner.utr_document_url,
    cleaner.national_insurance_number,
    cleaner.insurance_certificate_url,
    cleaner.training_certificate_url,
  ].some(hasAnyDocument);
}

type Admin = ReturnType<typeof createAdminClient>;

async function storageFolders(admin: Admin, bucket: string) {
  const folders = new Set<string>();
  const limit = 100;
  for (let offset = 0; ; offset += limit) {
    const { data, error } = await admin.storage.from(bucket).list("", {
      limit,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error || !data) throw new Error("Couldn’t check draft storage.");
    for (const entry of data) {
      if (!entry.id) folders.add(entry.name);
    }
    if (data.length < limit) return folders;
  }
}

export async function loadDormantApplicants(admin: Admin, applicants: Applicant[]) {
  const cutoff = dormantApplicantCutoff();
  const candidates = applicants.filter((applicant) => isDormantApplicantCandidate(applicant, cutoff));
  if (!candidates.length) return [];

  const [documentFolders, avatarFolders] = await Promise.all([
    storageFolders(admin, "cleaner-documents"),
    storageFolders(admin, "avatars"),
  ]);

  const eligibleIds = candidates.filter(({ id }) => !documentFolders.has(id)).map(({ id }) => id);
  const activeIds = new Set<string>();
  const cutoffDate = new Date(cutoff).toISOString();
  for (let start = 0; start < eligibleIds.length; start += 100) {
    const ids = eligibleIds.slice(start, start + 100);
    const { data, error } = await fetchAllRows((from, to) =>
      admin
        .from("skills_exam_attempts")
        .select("cleaner_id")
        .in("cleaner_id", ids)
        .or(`passed.eq.true,created_at.gt.${cutoffDate}`)
        .order("id")
        .range(from, to),
    );
    if (error) throw new Error("Couldn’t check skills test history.");
    for (const attempt of data) activeIds.add(attempt.cleaner_id);
  }

  // A profile photo uploaded by the wizard stays in the avatar bucket until submission.
  const possibleHeadshots = eligibleIds.filter((id) => !activeIds.has(id) && avatarFolders.has(id));
  for (let start = 0; start < possibleHeadshots.length; start += 10) {
    await Promise.all(possibleHeadshots.slice(start, start + 10).map(async (id) => {
      const { data, error } = await admin.storage.from("avatars").list(id, { search: "headshot-", limit: 100 });
      if (error || data?.some((file) => file.name.startsWith("headshot-"))) activeIds.add(id);
    }));
  }

  return eligibleIds.filter((id) => !activeIds.has(id));
}
