import { parseDocumentUrls } from "@/lib/cleaner/document-urls";
import { ukDateTime } from "@/lib/admin/format";

/** Admin pipeline stages (ADM-09.01). Derived from existing fields — board never writes status. */
export const PIPELINE_STAGES = [
  "account_created",
  "application_incomplete",
  "application_submitted",
  "documents_pending",
  "documents_under_review",
  "onboarding_call",
  "training_needed",
  "ready_to_activate",
  "active",
  "on_hold",
  "rejected",
] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export const PIPELINE_STAGE_LABELS: Record<PipelineStage, string> = {
  account_created: "Account created",
  active: "Active",
  application_incomplete: "Application incomplete",
  application_submitted: "Application submitted",
  documents_pending: "Documents pending",
  documents_under_review: "Documents under review",
  on_hold: "On hold",
  onboarding_call: "Onboarding call",
  ready_to_activate: "Ready to activate",
  rejected: "Rejected",
  training_needed: "Training / induction",
};

type PipelineRow = {
  application_reference?: string | null;
  created_at?: string | null;
  dbs_document_status?: string | null;
  dbs_document_url?: string | null;
  headshot_status?: string | null;
  headshot_url?: string | null;
  id_document_status?: string | null;
  id_document_url?: string | null;
  insurance_certificate_url?: string | null;
  insurance_status?: string | null;
  interview_status?: string | null;
  onboarding_complete?: boolean | null;
  right_to_work_route?: string | null;
  right_to_work_status?: string | null;
  skills_exam_passed?: boolean | null;
  status?: string | null;
  updated_at?: string | null;
  utr_document_status?: string | null;
  utr_document_url?: string | null;
  utr_number?: string | null;
};

function hasFile(value: string | null | undefined) {
  return parseDocumentUrls(value).some(Boolean);
}

function docState(
  uploaded: boolean,
  status: string | null | undefined,
): "missing" | "pending" | "verified" | "rejected" {
  if (!uploaded) return "missing";
  if (status === "verified") return "verified";
  if (status === "rejected" || status === "expired") return "rejected";
  return "pending";
}

/** Compute the recruitment pipeline stage for a cleaner profile. */
export function cleanerPipelineStage(row: PipelineRow): PipelineStage {
  const status = row.status ?? "pending";
  const interview = row.interview_status ?? "not_started";

  if (status === "removed" || interview === "failed") return "rejected";
  if (status === "suspended" || status === "in_training") return "on_hold";
  if (status === "certified" || status === "active") return "active";

  const onboardingComplete = row.onboarding_complete === true;
  const started =
    Boolean(row.application_reference) ||
    hasFile(row.id_document_url) ||
    Boolean(row.headshot_url);

  if (!onboardingComplete) {
    return started ? "application_incomplete" : "account_created";
  }

  const headshot = docState(Boolean(row.headshot_url), row.headshot_status);
  const id = docState(hasFile(row.id_document_url), row.id_document_status);
  const rtw = docState(Boolean(row.right_to_work_route), row.right_to_work_status);
  const utrUploaded = hasFile(row.utr_document_url);
  const utrOk =
    Boolean(row.utr_number) ||
    (utrUploaded && row.utr_document_status === "verified");
  const utrPending = utrUploaded && row.utr_document_status === "pending";
  const insurance = row.insurance_certificate_url
    ? docState(true, row.insurance_status)
    : null;
  const dbs = hasFile(row.dbs_document_url)
    ? docState(true, row.dbs_document_status)
    : null;

  const required = [headshot, id, rtw];
  const optionalPending = [
    utrPending ? "pending" : null,
    insurance === "pending" ? "pending" : null,
    dbs === "pending" ? "pending" : null,
  ].filter(Boolean);
  const needsReplacing =
    required.some((state) => state === "rejected") ||
    insurance === "rejected" ||
    dbs === "rejected" ||
    (utrUploaded &&
      (row.utr_document_status === "rejected" ||
        row.utr_document_status === "expired"));
  const underReview =
    required.some((state) => state === "pending") || optionalPending.length > 0;
  const missingRequired =
    required.some((state) => state === "missing") || !utrOk;
  const allRequiredVerified =
    required.every((state) => state === "verified") &&
    utrOk &&
    (insurance === null || insurance === "verified") &&
    (dbs === null || dbs === "verified");
  const callDone = interview === "completed";
  const inductionDone = row.skills_exam_passed === true;

  if (needsReplacing || missingRequired) return "documents_pending";
  if (underReview) return "documents_under_review";
  if (allRequiredVerified && !callDone) return "onboarding_call";
  if (allRequiredVerified && callDone && !inductionDone) return "training_needed";
  if (allRequiredVerified && callDone && inductionDone) return "ready_to_activate";
  return "application_submitted";
}

/** Best-effort “entered stage” proxy from timestamps already on the row. */
export function pipelineStageEnteredAt(
  stage: PipelineStage,
  row: PipelineRow,
): string | null {
  if (stage === "active" || stage === "on_hold" || stage === "rejected") {
    return row.updated_at ?? row.created_at ?? null;
  }
  if (stage === "account_created" || stage === "application_incomplete") {
    return row.created_at ?? null;
  }
  return row.updated_at ?? row.created_at ?? null;
}

export function formatTimeInStage(enteredAt: string | null, now = Date.now()) {
  if (!enteredAt) return "—";
  const ms = now - new Date(enteredAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const days = Math.floor(ms / 86_400_000);
  if (days < 1) return "Today";
  if (days === 1) return "1 day";
  if (days < 14) return `${days} days`;
  const weeks = Math.floor(days / 7);
  return weeks === 1 ? "1 week" : `${weeks} weeks`;
}

export function pipelineStageHint(enteredAt: string | null) {
  if (!enteredAt) return null;
  return `Since ${ukDateTime(enteredAt)}`;
}
