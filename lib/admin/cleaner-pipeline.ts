import { parseDocumentUrls } from "@/lib/cleaner/document-urls";
import { ukDateTime } from "@/lib/admin/format";
import { cleanerApprovalBlockers, type CleanerApprovalRow } from "@/lib/admin/cleaner-approval";
import { cleanerTaxReferenceCheck } from "@/lib/cleaner/tax-reference";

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

type PipelineRow = CleanerApprovalRow & {
  application_reference?: string | null;
  created_at?: string | null;
  status?: string | null;
  updated_at?: string | null;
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
    Boolean(row.skills_exam_passed) ||
    hasFile(row.id_document_url) ||
    Boolean(row.headshot_url);

  if (!onboardingComplete) {
    return started ? "application_incomplete" : "account_created";
  }

  const headshot = docState(Boolean(row.headshot_url), row.headshot_status);
  const id = docState(hasFile(row.id_document_url), row.id_document_status);
  const rtw = docState(Boolean(row.right_to_work_route), row.right_to_work_status);
  const taxReference = cleanerTaxReferenceCheck(row);
  const dbs = docState(hasFile(row.dbs_document_url), row.dbs_document_status);
  const required = [headshot, id, rtw, dbs];
  if (required.some((state) => state === "missing" || state === "rejected") || taxReference.status === "missing") {
    return "documents_pending";
  }
  if (required.includes("pending") || taxReference.status === "pending") return "documents_under_review";
  if (interview !== "completed") return "onboarding_call";
  if (!row.skills_exam_passed) return "training_needed";
  if (cleanerApprovalBlockers(row).length) return "documents_pending";
  return "ready_to_activate";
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
