"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { ActionError } from "@/components/shared/action-error";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ADMIN_INTERVIEW_STATUS_LABEL,
  adminCleanerStatusLabel,
} from "@/lib/admin/cleaner-status";
import type { InfoRequest } from "@/lib/cleaner/info-request";
import { onboardingCall } from "@/lib/admin/onboarding-calls";
import { formatInterviewSlot } from "@/lib/cleaner/interview-slots";
import { cn } from "@/lib/utils";
import type { InterviewStatus } from "@/types/cleaner";

const STATUS_AFTER: Record<string, string> = {
  approve: "certified",
  reject: "in_training",
  suspend: "suspended",
  remove: "removed",
  fail_interview: "in_training",
};

type ReadinessItem = {
  done: boolean;
  label: string;
  detail?: string;
};

export function CleanerReviewPanel({
  approvalBlockers,
  bio,
  cleanerId,
  currentStatus,
  documentChecks = [],
  infoRequest = null,
  onboardingComplete = true,
  interviewScheduledAt = null,
  interviewStatus,
  skillsAssessmentStatus = null,
  skillsExamPassed,
  skillsExamHistory = null,
  skillsExamScore,
  specialistReviewRequired = false,
  totalJobs,
  yearsExperience,
}: {
  /** From cleanerApprovalBlockers: the same checklist the approve action uses. */
  approvalBlockers: string[];
  bio: string | null;
  cleanerId: string;
  currentStatus: string;
  documentChecks?: Array<{ detail: string; done: boolean; label: string }>;
  /** The latest "Request more info" and the cleaner's reply, if any. */
  infoRequest?: InfoRequest | null;
  onboardingComplete?: boolean;
  interviewScheduledAt?: string | null;
  interviewStatus: InterviewStatus;
  skillsAssessmentStatus?: string | null;
  skillsExamPassed: boolean;
  /** Server-marked quiz attempts: how they got on and what to go over. */
  skillsExamHistory?: {
    attempts: number;
    best: number;
    passedOnAttempt: number | null;
    total: number;
    weakTopics: Array<{ times: number; topic: string }>;
  } | null;
  skillsExamScore: number | null;
  specialistReviewRequired?: boolean;
  totalJobs: number;
  yearsExperience: number;
}) {
  const router = useRouter();
  const { confirm, success } = useFeedback();
  // One note per decision, so text typed for one action never goes out
  // with another.
  const [callNote, setCallNote] = useState("");
  const [followNote, setFollowNote] = useState("");
  const [restrictNote, setRestrictNote] = useState("");
  const [status, setStatus] = useState(currentStatus);
  const [interview, setInterview] = useState(interviewStatus);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const noteOk = (note: string) => note.trim().length >= 3;

  useEffect(() => setStatus(currentStatus), [currentStatus]);
  useEffect(() => setInterview(interviewStatus), [interviewStatus]);

  async function act(action: string, note = "") {
    const reason = note.trim();
    const needsNote =
      action === "reject" ||
      action === "request_info" ||
      action === "fail_interview" ||
      action === "suspend" ||
      action === "remove";
    if (needsNote && !noteOk(reason)) {
      setMessage("Add a short note explaining this decision for the cleaner.");
      return;
    }

    if (
      action === "complete_interview" &&
      interviewScheduledAt &&
      new Date(interviewScheduledAt).getTime() > Date.now()
    ) {
      const ok = await confirm({
        action: "Mark complete",
        description: `The call is booked for ${formatInterviewSlot(interviewScheduledAt)}, which hasn’t happened yet. Only mark it complete if you’ve already spoken to them.`,
        title: "Mark the call complete early?",
      });
      if (!ok) return;
    }

    if (action === "reject" && isCertified) {
      const ok = await confirm({
        action: "Put on hold",
        description:
          "This cleaner is live. Putting them on hold stops new jobs until you approve them again.",
        title: "Take this cleaner off live jobs?",
        variant: "destructive",
      });
      if (!ok) return;
    }

    if (action === "suspend" || action === "remove") {
      const ok = await confirm({
        action: action === "suspend" ? "Suspend cleaner" : "Ban cleaner",
        description:
          action === "suspend"
            ? "They won’t receive new jobs until you reinstate them."
            : "This bans the cleaner from the platform. Be sure the note covers why.",
        title:
          action === "suspend" ? "Suspend this cleaner?" : "Ban this cleaner?",
        variant: "destructive",
      });
      if (!ok) return;
    }

    setBusy(true);
    setMessage(null);
    const response = await fetch(`/api/admin/cleaners/${cleanerId}`, {
      body: JSON.stringify({
        action,
        ...(reason ? { reason } : {}),
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json()) as { error?: string };
    setBusy(false);
    if (!response.ok) {
      setMessage(result.error ?? "Couldn’t update this cleaner.");
      return;
    }

    const nextStatus = STATUS_AFTER[action];
    if (nextStatus) setStatus(nextStatus);
    if (action === "complete_interview") setInterview("completed");
    if (action === "fail_interview") setInterview("failed");
    if (action === "reopen_interview") setInterview("awaiting");
    setCallNote("");
    setFollowNote("");
    setRestrictNote("");
    setMessage(null);
    success({
      kind: "done",
      title:
        action === "approve"
          ? wasOffLive
            ? "Cleaner reinstated"
            : "Cleaner approved"
          : action === "reject"
            ? "Cleaner put on hold"
            : action === "suspend"
              ? "Cleaner suspended"
              : action === "remove"
                ? "Cleaner banned"
                : action === "complete_interview"
                  ? "Onboarding call completed"
                  : action === "reopen_interview"
                    ? "Onboarding call reopened"
                  : action === "approve_skills"
                    ? "Specialist skills approved"
                    : action === "request_info"
                      ? "More information requested"
                      : action === "fail_interview"
                        ? "Onboarding call: didn’t proceed"
                        : "Cleaner updated",
      note: "The decision is logged against this account.",
    });
    router.refresh();
  }

  const isCertified = status === "certified" || status === "active";
  const isSuspended = status === "suspended";
  const isRemoved = status === "removed";
  const wasOffLive = isSuspended || isRemoved;
  const call = onboardingCall({
    interview_scheduled_at: interviewScheduledAt,
    interview_status: interview,
    onboarding_complete: onboardingComplete,
  });
  const callDetail = call ? `${call.label} · ${call.when}` : ADMIN_INTERVIEW_STATUS_LABEL[interview];
  const interviewDone = interview === "completed";
  const readiness: ReadinessItem[] = [
    {
      done: onboardingComplete,
      label: "Application submitted",
      detail: onboardingComplete
        ? undefined
        : "Uploads stay in draft until the cleaner submits the application.",
    },
    {
      done: interviewDone,
      label: "Onboarding call",
      detail: callDetail,
    },
    {
      done: skillsExamPassed,
      label: "Training / induction",
      detail: skillsExamHistory && (!skillsExamPassed || skillsExamHistory.passedOnAttempt)
        ? skillsExamHistory.passedOnAttempt
          ? `Passed on attempt ${skillsExamHistory.passedOnAttempt} of ${skillsExamHistory.attempts}${skillsExamScore != null ? ` (${skillsExamScore}/${skillsExamHistory.total})` : ""}`
          : `Not passed yet: ${skillsExamHistory.attempts} attempt${skillsExamHistory.attempts === 1 ? "" : "s"}, best ${skillsExamHistory.best}/${skillsExamHistory.total}`
        : skillsExamPassed
          ? `Passed${skillsExamScore != null ? ` (${skillsExamScore})` : ""}`
          : "Not passed",
    },
    ...(onboardingComplete ? documentChecks : []).map((check) => ({
      done: check.done,
      label: check.label,
      detail: check.detail,
    })),
  ];
  const canApprove = approvalBlockers.length === 0 && !isCertified;
  const showInterviewActions =
    interview !== "completed" && interview !== "failed";

  return (
    <div className="grid gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.85fr)]">
      <section className="rounded-xl border bg-card p-4 sm:p-5">
        <p className="text-sm sm:text-base">{bio || "No bio yet."}</p>
        <p className="mt-3 text-sm text-muted-foreground">
          {yearsExperience} years experience
        </p>
        <div className="mt-5 w-fit text-center">
          <Metric label="Jobs" value={totalJobs} />
        </div>

        <div className="mt-5 border-t pt-4">
          <h3 className="text-sm font-semibold">Onboarding readiness</h3>
          <ul className="mt-3 space-y-2">
            {readiness.map((item) => (
              <li
                className="flex items-start gap-2.5 text-sm"
                key={item.label}
              >
                <span
                  aria-hidden
                  className={cn(
                    "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
                    item.done
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-900",
                  )}
                >
                  {item.done ? "✓" : "!"}
                </span>
                <span className="min-w-0">
                  <span className="font-medium text-foreground">
                    {item.label}
                  </span>
                  {item.detail ? (
                    <span className="mt-0.5 block text-muted-foreground">
                      {item.detail}
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-4 sm:p-5">
        <h2 className="font-semibold">Decide</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {isCertified
            ? "This cleaner is live. Use follow up or restrict if something needs to change."
            : wasOffLive
              ? `This cleaner is ${isRemoved ? "banned" : "suspended"}. Reinstate them once the issue is resolved.`
              : "Approve once the required checks and onboarding call are complete. A National Insurance number or verified UTR proof satisfies the tax check."}
        </p>

        {call?.draft ? (
          <DecisionPhase step="1" title="Onboarding call" hint={callDetail}>
            <p className="text-sm text-muted-foreground">The cleaner must submit their application to book this time.</p>
          </DecisionPhase>
        ) : showInterviewActions ? (
          <DecisionPhase
            step="1"
            title="Onboarding call"
            hint={
              call
                ? callDetail
                : "No call booked yet. Mark the outcome after you’ve spoken to them."
            }
          >
            {skillsExamHistory?.weakTopics.length ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5">
                <p className="font-semibold text-foreground">Go over on the call</p>
                <p className="mt-0.5 text-muted-foreground">
                  From their quiz attempts:{" "}
                  {skillsExamHistory.weakTopics
                    .map((item) => (item.times > 1 ? `${item.topic} (missed ${item.times} times)` : item.topic))
                    .join(", ")}
                </p>
              </div>
            ) : null}
            <Button
              className="min-h-11 w-full"
              disabled={busy}
              onClick={() => void act("complete_interview")}
            >
              Mark call complete
            </Button>
            <details className="group rounded-lg border px-3 py-2">
              <summary className="cursor-pointer text-sm font-medium text-muted-foreground">
                They didn’t proceed
              </summary>
              <div className="mt-3 grid gap-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                    Note for the cleaner
                  </span>
                  <Input
                    onChange={(event) => setCallNote(event.target.value)}
                    placeholder="e.g. Could not verify identity on the call"
                    value={callNote}
                  />
                </label>
                <Button
                  className="min-h-11 w-full"
                  disabled={busy || !noteOk(callNote)}
                  onClick={() => void act("fail_interview", callNote)}
                  variant="outline"
                >
                  Mark didn’t proceed
                </Button>
              </div>
            </details>
          </DecisionPhase>
        ) : (
          <DecisionPhase
            step="1"
            title="Onboarding call"
            hint={callDetail}
          >
            {!isCertified ? (
              <Button
                className="min-h-11 w-full"
                disabled={busy}
                onClick={() => void act("reopen_interview")}
                variant="outline"
              >
                Reopen call
              </Button>
            ) : null}
          </DecisionPhase>
        )}

        <DecisionPhase
          step="2"
          title={wasOffLive ? "Reinstate" : "Go live"}
          hint={
            isCertified
              ? `Already ${adminCleanerStatusLabel(status).toLowerCase()}`
              : wasOffLive
                ? "Puts them back on live jobs once the required checks are complete."
                : "Complete the required checks before approving for live jobs."
          }
        >
          {!isCertified ? (
            <Button
              className="min-h-11 w-full"
              disabled={busy || !canApprove}
              onClick={() => void act("approve")}
            >
              {wasOffLive ? "Reinstate for live jobs" : "Approve for live jobs"}
            </Button>
          ) : null}
          {!isCertified && !onboardingComplete ? (
            <p className="rounded-lg bg-muted px-3 py-2.5 text-sm">
              Waiting for the cleaner to submit. Check draft upload counts below.
            </p>
          ) : !isCertified && approvalBlockers.length > 0 ? (
            <div className="rounded-lg bg-muted px-3 py-2.5 text-xs leading-5">
              <p className="font-medium text-foreground">Still to do</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
                {approvalBlockers.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {specialistReviewRequired &&
          skillsAssessmentStatus !== "approved" ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-3 text-sm text-amber-950">
              <p className="font-medium">Specialist skills pending</p>
              <p className="mt-1 text-amber-900/80">
                Excluded from specialist services until approved.
              </p>
              <Button
                className="mt-3 min-h-11 w-full"
                disabled={busy}
                onClick={() => void act("approve_skills")}
                variant="outline"
              >
                Approve specialist skills
              </Button>
            </div>
          ) : null}
        </DecisionPhase>

        {!isRemoved ? (
          <DecisionPhase
            title="Follow up"
            hint="Your note is sent to the cleaner by email, in the app and as a push notification."
          >
            {infoRequest ? (
              <div
                className={cn(
                  "rounded-lg border px-3 py-2.5 text-xs leading-5",
                  infoRequest.responded_at
                    ? "border-emerald-200 bg-emerald-50"
                    : "border-amber-200 bg-amber-50",
                )}
              >
                <p className="font-semibold text-foreground">
                  {infoRequest.responded_at
                    ? `Cleaner replied ${formatShortDate(infoRequest.responded_at)}`
                    : `Waiting on the cleaner since ${formatShortDate(infoRequest.requested_at)}`}
                </p>
                <p className="mt-1 text-muted-foreground">You asked: {infoRequest.note}</p>
                {infoRequest.response ? (
                  <p className="mt-1 whitespace-pre-line text-foreground">
                    They said: {infoRequest.response}
                  </p>
                ) : null}
              </div>
            ) : null}
            <Input
              onChange={(event) => setFollowNote(event.target.value)}
              placeholder="e.g. Please re-upload a clearer DBS certificate"
              value={followNote}
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                className="min-h-11"
                disabled={busy || !noteOk(followNote)}
                onClick={() => void act("request_info", followNote)}
                variant="outline"
              >
                Request more info
              </Button>
              <Button
                className="min-h-11"
                disabled={busy || !noteOk(followNote)}
                onClick={() => void act("reject", followNote)}
                variant="outline"
              >
                {isCertified ? "Take off live jobs" : "Keep on hold"}
              </Button>
            </div>
          </DecisionPhase>
        ) : null}

        {!isRemoved ? (
          <DecisionPhase
            title="Restrict account"
            hint="A note is required. It’s logged and sent to the cleaner."
          >
            <Input
              onChange={(event) => setRestrictNote(event.target.value)}
              placeholder="e.g. Repeated no-shows after warnings"
              value={restrictNote}
            />
            <div className={cn("grid gap-2", !isSuspended && "sm:grid-cols-2")}>
              {!isSuspended ? (
                <Button
                  className="min-h-11"
                  disabled={busy || !noteOk(restrictNote)}
                  onClick={() => void act("suspend", restrictNote)}
                  variant="outline"
                >
                  Suspend
                </Button>
              ) : null}
              <Button
                className="min-h-11"
                disabled={busy || !noteOk(restrictNote)}
                onClick={() => void act("remove", restrictNote)}
                variant="destructive"
              >
                Ban
              </Button>
            </div>
          </DecisionPhase>
        ) : null}

        {message ? (
          <div className="mt-3">
            <ActionError
              message={message}
              title="Couldn’t update this cleaner"
            />
          </div>
        ) : null}
      </section>
    </div>
  );
}

function formatShortDate(value: string) {
  return new Date(value).toLocaleString("en-GB", {
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    timeZone: "Europe/London",
  });
}

function DecisionPhase({
  children,
  hint,
  step,
  title,
}: {
  children: ReactNode;
  hint?: string;
  /** Numbered for the approval path; follow-up and restrict aren't steps. */
  step?: string;
  title: string;
}) {
  return (
    <div className="mt-5 border-t pt-4">
      <div className="mb-3 flex items-baseline gap-2">
        {step ? (
          <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            {step}
          </span>
        ) : null}
        <h3 className="font-semibold text-foreground">{title}</h3>
      </div>
      {hint ? (
        <p className="mb-3 text-xs leading-5 text-muted-foreground">{hint}</p>
      ) : null}
      <div className="grid gap-2">{children}</div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg bg-muted p-2.5 sm:p-3">
      <b className="block break-words text-sm sm:text-base">{value}</b>
      <small className="block text-muted-foreground">{label}</small>
    </div>
  );
}
