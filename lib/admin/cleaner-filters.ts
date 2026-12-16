import type { AdminCleaner } from "@/types/admin";

export const primaryCleanerFilters = [
  "all",
  "incomplete",
  "pending",
  "quiz_passed",
  "approved",
  "in_training",
] as const;

export const moreCleanerFilters = ["dormant", "suspended", "removed"] as const;

export type CleanerFilter =
  | (typeof primaryCleanerFilters)[number]
  | (typeof moreCleanerFilters)[number];

export const cleanerFilterLabels: Record<CleanerFilter, string> = {
  all: "All",
  incomplete: "Incomplete",
  pending: "Needs review",
  quiz_passed: "Quiz passed",
  approved: "Approved",
  in_training: "On hold",
  dormant: "Dormant applicants",
  suspended: "Suspended",
  removed: "Banned",
};

export function cleanerStatusFilter(
  cleaner: AdminCleaner,
  dormant: ReadonlySet<string>,
) {
  const profile = cleaner.cleaner_profiles;
  if (!profile) return null;
  switch (profile.status) {
    case "pending":
      if (dormant.has(cleaner.id)) return "dormant";
      return profile.onboarding_complete === false ? "incomplete" : "pending";
    case "active":
    case "certified":
      return "approved";
    case "in_training":
    case "suspended":
    case "removed":
      return profile.status;
    default:
      return null;
  }
}

// Build the rows and counts from the same search results, before pagination.
// A quiz pass can overlap any status, including an incomplete application.
export function groupCleaners(
  cleaners: AdminCleaner[],
  dormant: ReadonlySet<string>,
) {
  const groups: Record<CleanerFilter, AdminCleaner[]> = {
    all: cleaners,
    incomplete: [],
    pending: [],
    quiz_passed: [],
    approved: [],
    in_training: [],
    dormant: [],
    suspended: [],
    removed: [],
  };
  for (const cleaner of cleaners) {
    const status = cleanerStatusFilter(cleaner, dormant);
    if (status) groups[status].push(cleaner);
    if (cleaner.cleaner_profiles?.skills_exam_passed)
      groups.quiz_passed.push(cleaner);
  }
  return groups;
}
