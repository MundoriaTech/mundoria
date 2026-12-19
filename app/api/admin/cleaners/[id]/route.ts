import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { getRecordedSkillsPass } from "@/lib/cleaner/skills-exam-attempts";
import { cleanerApprovalBlockers } from "@/lib/admin/cleaner-approval";
import {
  readInfoRequest,
  withInfoRequest,
  withoutInfoRequest,
} from "@/lib/cleaner/info-request";
import {
  CLEANER_DOCUMENT_LABELS,
  documentStatusColumn,
  documentVerifiedColumn,
  isCleanerDocumentKind,
  writeDocumentReview,
} from "@/lib/cleaner/document-reviews";
import {
  mergeVerificationFlags,
  reasonSuggestsUnreadableDoc,
} from "@/lib/cleaner/onboarding-compliance";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { syncCleanerToZoho } from "@/lib/zoho/sync-jobs";
import { lifecycleEmailEnabled } from "@/lib/email/lifecycle-rules";
import { sendCleanerLifecycleEmail } from "@/lib/email/lifecycle-schedule";
import {
  createInAppNotification,
  sendOneSignalNotification,
} from "@/lib/notifications/send";

const schema = z.object({
  action: z.enum([
    "approve",
    "reject",
    "suspend",
    "remove",
    "complete_interview",
    "fail_interview",
    "reopen_interview",
    "approve_skills",
    "request_info",
    "review_document",
  ]),
  document_kind: z
    .enum(["dbs", "id", "utr", "insurance", "headshot", "right_to_work"])
    .optional(),
  document_decision: z.enum(["verified", "rejected"]).optional(),
  work_restriction: z.enum(["unrestricted", "restricted"]).optional(),
  flag_unreadable_doc: z.boolean().optional().default(false),
  reason: z.string().trim().optional().default(""),
});

const NOTE_REQUIRED_ACTIONS = new Set([
  "reject",
  "request_info",
  "fail_interview",
  "suspend",
  "remove",
]);

const DEFAULT_ACTION_NOTES: Record<string, string> = {
  approve: "Approved for live jobs after onboarding call and document checks.",
  approve_skills: "Specialist skills approved.",
  complete_interview: "Onboarding call marked complete.",
  reopen_interview: "Onboarding call reopened.",
  review_document: "Approved.",
};

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Invalid cleaner action request.",
      },
      { status: 400 },
    );
  }
  const {
    action,
    document_decision,
    document_kind,
    flag_unreadable_doc,
    work_restriction,
  } = parsed.data;
  let reason = parsed.data.reason.trim();
  if (
    action === "review_document" &&
    parsed.data.document_decision === "rejected" &&
    reason.length < 3
  ) {
    return NextResponse.json(
      { error: "Add a short reason so the cleaner knows what to fix." },
      { status: 400 },
    );
  }
  if (NOTE_REQUIRED_ACTIONS.has(action) && reason.length < 3) {
    return NextResponse.json(
      {
        error:
          "Add a short note (at least 3 characters) explaining this decision.",
      },
      { status: 400 },
    );
  }
  if (!reason) {
    reason = DEFAULT_ACTION_NOTES[action] ?? `Admin action: ${action}`;
  }

  const { data: current } = await auth.admin
    .from("cleaner_profiles")
    .select(
      "onboarding_complete,interview_status,interview_scheduled_at,skills_exam_passed,status,headshot_url,headshot_status,national_insurance_number,utr_number,utr_verified,utr_document_url,utr_document_status,dbs_verified,dbs_document_url,dbs_document_status,id_document_url,id_document_status,right_to_work_route,right_to_work_status,right_to_work_restriction,right_to_work_expires_on,verification_flags",
    )
    .eq("id", params.id)
    .single();

  if (
    ["complete_interview", "reopen_interview", "fail_interview"].includes(action) &&
    current?.interview_scheduled_at && !current.onboarding_complete && current.interview_status === "not_started"
  ) {
    return NextResponse.json({ error: "This call time is still a draft. Wait for the cleaner to submit." }, { status: 409 });
  }

  if (action === "review_document") {
    if (!document_kind || !isCleanerDocumentKind(document_kind)) {
      return NextResponse.json(
        { error: "Choose which document you are reviewing." },
        { status: 400 },
      );
    }
    if (document_kind === "insurance" || (document_kind === "utr" && current?.national_insurance_number?.trim())) {
      return NextResponse.json({ error: "This file is for reference only." }, { status: 400 });
    }
    if (!document_decision) {
      return NextResponse.json(
        { error: "Choose approve or reject for this document." },
        { status: 400 },
      );
    }
  }

  const updates: Record<string, unknown> = {};
  if (action === "approve") {
    if (!current) return NextResponse.json({ error: "Cleaner profile unavailable." }, { status: 404 });
    if (!current.skills_exam_passed) {
      const pass = await getRecordedSkillsPass(auth.admin, params.id).catch(() => undefined);
      if (pass === undefined) {
        return NextResponse.json({ error: "Could not check the quiz result. Try again." }, { status: 503 });
      }
      if (pass) {
        updates.skills_exam_passed = true;
        updates.skills_exam_score = pass.score;
        updates.skills_exam_completed_at = pass.created_at;
      }
    }
    const blockers = cleanerApprovalBlockers({
      ...current,
      skills_exam_passed: current.skills_exam_passed || updates.skills_exam_passed === true,
    });
    if (blockers.length > 0) {
      return NextResponse.json(
        { error: `Before going live, finish: ${blockers.join(", ")}.` },
        { status: 400 },
      );
    }
  }

  const status =
    action === "approve"
      ? "certified"
      : action === "reject" || action === "fail_interview"
        ? "in_training"
        : action === "suspend"
          ? "suspended"
          : action === "remove"
            ? "removed"
            : undefined;
  if (status) updates.status = status;

  if (action === "complete_interview") {
    updates.interview_status = "completed";
    updates.interview_notes = reason;
    updates.interview_completed_at = new Date().toISOString();
    updates.interview_completed_by = auth.user.id;
  }

  // Undo a call outcome marked by mistake (or give a second call).
  if (action === "reopen_interview") {
    updates.interview_status = "awaiting";
    updates.interview_completed_at = null;
    updates.interview_completed_by = null;
  }

  if (action === "fail_interview") {
    updates.interview_status = "failed";
    updates.interview_notes = reason;
    updates.interview_completed_at = new Date().toISOString();
    updates.interview_completed_by = auth.user.id;
    updates.certification_passed = false;
    updates.certification_notes = reason;
    updates.certification_assessed_by = auth.user.id;
    updates.certification_assessed_at = new Date().toISOString();
  }

  if (action === "review_document" && document_kind && document_decision) {
    if (document_kind === "right_to_work" && document_decision === "verified") {
      if (current?.right_to_work_route === "share_code") {
        if (!work_restriction) {
          return NextResponse.json(
            {
              error:
                "After you check the share code on GOV.UK, mark restricted work or non-restricted work.",
            },
            { status: 400 },
          );
        }
        updates.right_to_work_restriction = work_restriction;
      } else if (current?.right_to_work_route === "british_irish") {
        updates.right_to_work_restriction = "unrestricted";
      }
    }
    const statusColumn = documentStatusColumn(document_kind);
    const verifiedColumn = documentVerifiedColumn(document_kind);
    updates[statusColumn] = document_decision;
    if (verifiedColumn) {
      updates[verifiedColumn] = document_decision === "verified";
    }
    updates.verification_flags = writeDocumentReview(
      (current?.verification_flags as Record<string, unknown> | null) ?? {},
      document_kind,
      {
        decision: document_decision,
        note: reason,
        reviewed_at: new Date().toISOString(),
        reviewed_by: auth.user.id,
      },
    );
    // A rejected document only needs that document replaced; the rest of
    // the application stays as it is. Approving clears the re-upload ask.
    if (document_decision === "verified") {
      const flags = updates.verification_flags as Record<string, unknown>;
      if (flags.unreadable_doc_kind === document_kind || flags.unreadable_doc) {
        flags.unreadable_doc = false;
        flags.unreadable_doc_hint = null;
        flags.unreadable_doc_kind = null;
        flags.unreadable_doc_flagged_at = null;
      }
    }
  }

  if (action === "approve") {
    // Documents must already be individually verified above.
    updates.certification_passed = true;
    updates.certification_notes = reason;
    updates.certification_assessed_by = auth.user.id;
    updates.certification_assessed_at = new Date().toISOString();
  }
  if (action === "reject" || action === "request_info") {
    if (action === "reject") {
      updates.certification_passed = false;
      updates.certification_notes = reason;
      updates.certification_assessed_by = auth.user.id;
      updates.certification_assessed_at = new Date().toISOString();
    }
    if (
      flag_unreadable_doc ||
      reasonSuggestsUnreadableDoc(reason)
    ) {
      updates.verification_flags = mergeVerificationFlags(
        (current?.verification_flags as Record<string, unknown> | null) ?? {},
        {
          unreadable_doc: true,
          unreadable_doc_hint: reason,
          unreadable_doc_flagged_at: new Date().toISOString(),
        },
      );
    }
  }
  // Track the request so admins see it's waiting on the cleaner, and the
  // cleaner sees what was asked and can reply. Going live closes it.
  if (action === "request_info") {
    updates.verification_flags = withInfoRequest(
      (updates.verification_flags as Record<string, unknown> | undefined) ??
        (current?.verification_flags as Record<string, unknown> | null),
      reason,
      auth.user.id,
    );
  }
  // Putting someone on hold settles a request they've already answered.
  if (action === "reject") {
    const flags =
      (updates.verification_flags as Record<string, unknown> | undefined) ??
      (current?.verification_flags as Record<string, unknown> | null);
    if (readInfoRequest(flags)?.responded_at) {
      updates.verification_flags = withoutInfoRequest(flags);
    }
  }
  if (action === "approve") {
    updates.verification_flags = withoutInfoRequest(
      current?.verification_flags as Record<string, unknown> | null,
    );
  }
  if (action === "approve_skills") {
    updates.skills_assessment_status = "approved";
    updates.specialist_review_required = false;
  }
  if (Object.keys(updates).length > 0) {
    const { error } = await auth.admin
      .from("cleaner_profiles")
      .update(updates)
      .eq("id", params.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await logAdminAction({
    action,
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "cleaner",
    metadata: {
      ...(document_kind ? { document_kind } : {}),
      ...(document_decision ? { document_decision } : {}),
    },
    reason,
  });
  // Recruit mirrors the decision: lifecycle stage, documents, call, activation.
  await syncCleanerToZoho(params.id);

  // Reopening a call is internal; the cleaner isn't told.
  if (action === "reopen_interview") {
    revalidatePath(`/admin/cleaners/${params.id}`);
    return NextResponse.json({ success: true });
  }

  // Status before this action: "on hold" reads differently for a live cleaner.
  const wasLive =
    current?.status === "certified" || current?.status === "active";

  const documentLabel =
    document_kind && isCleanerDocumentKind(document_kind)
      ? CLEANER_DOCUMENT_LABELS[document_kind]
      : "Document";

  const notificationBody =
    action === "approve"
      ? "You are approved and can now receive cleaning jobs."
      : action === "reject"
        ? wasLive
          ? `You've been taken off live jobs for now. Note from Mundoria: ${reason}`
          : `Your application is on hold. Note from Mundoria: ${reason}`
        : action === "request_info"
          ? `We need a little more information to finish reviewing your application: ${reason}`
          : action === "review_document" && document_decision === "verified"
            ? `Your ${documentLabel} document was accepted.`
            : action === "review_document" && document_decision === "rejected"
              ? `Your ${documentLabel} needs another look: ${reason} You can upload a new one from your profile.`
          : action === "approve_skills"
            ? "Your specialist skills have been reviewed and approved."
        : action === "complete_interview"
          ? "Your onboarding call is complete. Mundoria will finish document review shortly."
          : action === "fail_interview"
            ? `Your onboarding call didn’t lead to approval this time. Note from Mundoria: ${reason}`
            : action === "suspend"
              ? `Your cleaner account has been temporarily suspended. Reason: ${reason}`
              : action === "remove"
                ? `Your cleaner account has been removed from Mundoria. Reason: ${reason}`
                : `Your cleaner account was updated: ${action}.`;

  const notificationTitle =
    action === "approve"
      ? "You're approved"
      : action === "reject"
        ? wasLive
          ? "Paused from live jobs"
          : "Application on hold"
        : action === "request_info"
          ? "More information needed"
          : action === "review_document" && document_decision === "verified"
            ? `${documentLabel} accepted`
            : action === "review_document" && document_decision === "rejected"
              ? `${documentLabel} needs another look`
          : action === "approve_skills"
            ? "Specialist skills approved"
        : action === "complete_interview"
          ? "Onboarding call complete"
          : action === "fail_interview"
            ? "Onboarding call update"
            : action === "suspend"
              ? "Account suspended"
              : action === "remove"
                ? "Account removed"
                : "Account update";

  await createInAppNotification(
    params.id,
    `cleaner_${action}`,
    notificationTitle,
    notificationBody,
    { action, reason },
  );

  try {
    const { data: recipient } = await auth.admin
      .from("profiles")
      .select("email,full_name,onesignal_player_id,notification_preferences")
      .eq("id", params.id)
      .maybeSingle();
    const preferences = recipient?.notification_preferences as
      | { push?: boolean }
      | undefined;
    if (preferences?.push !== false) {
      await sendOneSignalNotification({
        body: notificationBody,
        data: { action },
        playerId: (recipient?.onesignal_player_id as string | null) ?? null,
        title: notificationTitle,
        userId: params.id,
      });
    }

    if (
      (action === "fail_interview" ||
        action === "suspend" ||
        action === "remove") &&
      recipient?.email
    ) {
      const fullName = (recipient.full_name as string | null) ?? "";
      await sendBrandedEmail({
        data: {
          appUrl:
            process.env.NEXT_PUBLIC_APP_URL ?? new URL(request.url).origin,
          body: notificationBody,
          firstName: fullName.split(" ")[0] || undefined,
          fullName: fullName || undefined,
          reason,
          title: notificationTitle,
        },
        template: "cleaner.account_update",
        to: recipient.email as string,
      });
    }

    // A suspended cleaner restored with "approve" gets the access-restored
    // email (lifecycle cleaner.24) instead of "You're approved".
    const restored = action === "approve" && current?.status === "suspended" && lifecycleEmailEnabled("cleaner.24");
    if (restored && recipient?.email) {
      await sendCleanerLifecycleEmail("cleaner.24", recipient.email as string, (recipient.full_name as string | null) ?? "");
    }

    if (
      !restored &&
      (action === "approve" ||
        action === "reject" ||
        action === "request_info" ||
        (action === "review_document" && document_decision === "rejected")) &&
      recipient?.email
    ) {
      const fullName = (recipient.full_name as string | null) ?? "";
      await sendBrandedEmail({
        data: {
          appUrl:
            process.env.NEXT_PUBLIC_APP_URL ?? new URL(request.url).origin,
          firstName: fullName.split(" ")[0] || undefined,
          fullName: fullName || undefined,
          reason:
            action === "review_document"
              ? `${documentLabel}: ${reason}`
              : reason,
          live: action === "reject" && wasLive ? "yes" : undefined,
        },
        template:
          action === "approve"
            ? "cleaner.application_approved"
            : action === "reject"
              ? "cleaner.application_on_hold"
              : "cleaner.application_needs_info",
        to: recipient.email as string,
      });
    }
  } catch (notifyError) {
    Sentry.captureException(notifyError);
  }

  revalidatePath(`/admin/cleaners/${params.id}`);
  revalidatePath(`/admin/cleaner/${params.id}`);
  revalidatePath("/admin/cleaners");
  revalidatePath("/admin/cleaners/calls");
  revalidatePath("/admin/cleaners/pipeline");
  revalidatePath("/admin/dashboard");
  revalidatePath("/cleaner/profile");
  revalidatePath("/cleaner/dashboard");

  return NextResponse.json({ success: true });
}
