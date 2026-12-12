import { parseDocumentUrls } from "@/lib/cleaner/document-urls";

/** The cleaner_profiles fields that decide whether they can go live. */
export type CleanerApprovalRow = {
  dbs_document_status?: string | null;
  dbs_document_url?: string | null;
  dbs_verified?: boolean | null;
  headshot_status?: string | null;
  headshot_url?: string | null;
  id_document_status?: string | null;
  id_document_url?: string | null;
  insurance_certificate_url?: string | null;
  insurance_expiry_date?: string | null;
  insurance_status?: string | null;
  interview_status?: string | null;
  national_insurance_number?: string | null;
  onboarding_complete?: boolean | null;
  right_to_work_expires_on?: string | null;
  right_to_work_restriction?: string | null;
  right_to_work_route?: string | null;
  right_to_work_status?: string | null;
  skills_exam_passed?: boolean | null;
  utr_document_status?: string | null;
  utr_document_url?: string | null;
  utr_number?: string | null;
};

function hasFile(value: string | null | undefined) {
  return parseDocumentUrls(value).some(Boolean);
}

/**
 * What still stands between a cleaner and live jobs, in plain words. Used by
 * the approve action (which refuses while anything is listed) and by the
 * admin page, so the button and the server always agree.
 *
 * Cleaners can submit while checks are outstanding. Approval checks their
 * interview, training, ID, headshot, tax identifier, DBS, insurance and right to work.
 */
export function cleanerApprovalBlockers(
  row: CleanerApprovalRow | null | undefined,
  today = new Date().toISOString().slice(0, 10),
): string[] {
  if (!row) return ["Cleaner profile not found"];
  const blockers: string[] = [];
  if (row.onboarding_complete === false) blockers.push("Application submission");
  if (row.interview_status !== "completed") blockers.push("Onboarding call");
  // Training / induction = online skills exam + charter (ADM-09.01).
  if (!row.skills_exam_passed) blockers.push("Training / induction");

  if (!row.headshot_url) blockers.push("Headshot (not uploaded)");
  else if (row.headshot_status !== "verified") blockers.push("Headshot");

  if (!hasFile(row.id_document_url)) blockers.push("Government ID (not uploaded)");
  else if (row.id_document_status !== "verified") blockers.push("Government ID");

  if (!row.national_insurance_number && !row.utr_number && !hasFile(row.utr_document_url)) {
    blockers.push(process.env.CLEANER_NATIONAL_INSURANCE_ENABLED === "true"
      ? "National Insurance number (not provided)"
      : "UTR (not provided)");
  }

  if (hasFile(row.utr_document_url) && row.utr_document_status !== "verified") {
    blockers.push("UTR proof");
  }

  if (!hasFile(row.dbs_document_url)) blockers.push("DBS (not uploaded)");
  else if (row.dbs_document_status !== "verified" || !row.dbs_verified) {
    blockers.push("DBS");
  }

  if (!hasFile(row.insurance_certificate_url)) blockers.push("Insurance (not uploaded)");
  else if (row.insurance_status !== "verified") blockers.push("Insurance");
  else if (row.insurance_expiry_date && row.insurance_expiry_date < today) {
    blockers.push("Insurance (expired: ask for the renewed certificate)");
  }

  if (!row.right_to_work_route) {
    blockers.push("Right to work (not provided yet)");
  } else if (row.right_to_work_status !== "verified") {
    blockers.push("Right to work");
  } else if (row.right_to_work_expires_on && row.right_to_work_expires_on < today) {
    blockers.push("Right to work (expired)");
  } else if (
    row.right_to_work_route === "share_code" &&
    row.right_to_work_restriction !== "unrestricted" &&
    row.right_to_work_restriction !== "restricted"
  ) {
    blockers.push("Right to work (record the GOV.UK result)");
  }
  return blockers;
}
