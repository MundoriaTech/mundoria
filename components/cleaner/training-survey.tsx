"use client";

import { useEffect, useState } from "react";

import { OnboardingCheckbox } from "@/components/cleaner/onboarding-primitives";
import { FieldError } from "@/components/shared/action-error";
import {
  CHARTER_AGREEMENTS,
  SKILLS_EXAM_PASS_SCORE,
  TRAINING_PAGES,
  answerIsComplete,
  questionsForPage,
  type SkillsExamAnswer,
  type SkillsExamQuestion,
} from "@/lib/cleaner/skills-exam";
import { cn } from "@/lib/utils";

type CheckResult = {
  lockedUntil: string | null;
  passed: boolean;
  score: number;
  total: number;
  triesLeft: number;
  weakTopics: Array<{ help: string | null; topic: string }>;
};

function ukDateTime(value: string) {
  return new Date(value).toLocaleString("en-GB", {
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    month: "long",
    timeZone: "Europe/London",
  });
}

export function TrainingSurvey({
  agreements,
  answers,
  error,
  examPassed,
  onAgreements,
  onAnswers,
  onExamPassed,
}: {
  agreements: boolean[];
  answers: Record<string, SkillsExamAnswer>;
  error?: string;
  examPassed: boolean;
  onAgreements: (next: boolean[]) => void;
  onAnswers: (next: Record<string, SkillsExamAnswer>) => void;
  onExamPassed: () => void;
}) {
  const [page, setPage] = useState(0);
  const [pageError, setPageError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);

  // Refresh the lock or recover a pass recorded in another session.
  useEffect(() => {
    if (examPassed) return;
    let cancelled = false;
    void fetch("/api/cleaner/skills-exam")
      .then((response) => (response.ok ? response.json() : null))
      .then((status: { lockedUntil?: string | null; passed?: boolean } | null) => {
        if (cancelled) return;
        if (status?.lockedUntil) setLockedUntil(status.lockedUntil);
        if (status?.passed) onExamPassed();
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once when the quiz opens
  }, []);

  /** Marked on the server; the browser never knows the answers. */
  async function checkAnswers() {
    setChecking(true);
    setPageError(null);
    try {
      const response = await fetch("/api/cleaner/skills-exam", {
        body: JSON.stringify({ answers }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const body = (await response.json().catch(() => ({}))) as Partial<CheckResult> & {
        error?: string;
        lockedUntil?: string | null;
      };
      if (response.status === 423) {
        setLockedUntil(body.lockedUntil ?? null);
        return false;
      }
      if (!response.ok) {
        setPageError(body.error ?? "Couldn’t check your answers. Try again.");
        return false;
      }
      const next = body as CheckResult;
      setResult(next);
      setLockedUntil(next.lockedUntil);
      if (next.passed) onExamPassed();
      return next.passed;
    } catch {
      setPageError("Couldn’t check your answers. Try again.");
      return false;
    } finally {
      setChecking(false);
    }
  }
  const visiblePage = examPassed ? TRAINING_PAGES.length - 1 : page;
  const current = TRAINING_PAGES[visiblePage];
  const progress = Math.round(((visiblePage + 1) / TRAINING_PAGES.length) * 100);

  async function goNext() {
    if (current.id === "situations" || current.id === "skills") {
      const missing = questionsForPage(current.id).some(
        (question) => !answerIsComplete(question, answers[question.id]),
      );
      if (missing) {
        setPageError("Answer every question on this page before you continue.");
        return;
      }
    }
    // The last question page is where the answers are marked.
    if (current.id === "skills" && !examPassed) {
      const passed = await checkAnswers();
      if (!passed) return;
    }
    setPageError(null);
    setPage((value) => Math.min(value + 1, TRAINING_PAGES.length - 1));
  }

  return (
    <div>
      <div className="h-1.5 overflow-hidden rounded-full bg-[#f3eef8]">
        <div className="h-full rounded-full bg-[#312c79]" style={{ width: `${progress}%` }} />
      </div>
      <p className="mt-3 text-sm font-medium text-[#8b84a8]">
        {visiblePage + 1} of {TRAINING_PAGES.length}
      </p>
      <h3 className="mt-1 text-xl font-semibold tracking-[-0.03em] text-[#1c133b]">
        {current.title}
      </h3>

      {current.id === "intro" ? <Intro /> : null}
      {current.id === "situations" || current.id === "skills" ? (
        <div className="mt-5 space-y-5">
          {current.id === "situations" ? (
            <p className="text-sm leading-6 text-[#6b6588]">
              These questions check how you would handle a real visit.
            </p>
          ) : (
            <p className="text-sm leading-6 text-[#6b6588]">
              These questions check everyday cleaning choices. Where it says to
              select both, tick the two that are right.
            </p>
          )}
          {questionsForPage(current.id).map((question, index) => (
            <QuestionField
              answer={answers[question.id]}
              index={(current.id === "skills" ? 6 : 0) + index}
              key={question.id}
              onChange={(next) =>
                onAnswers({
                  ...answers,
                  [question.id]: next,
                })
              }
              question={question}
            />
          ))}
        </div>
      ) : null}
      {current.id === "charter" ? (
        <>
          <p className="mt-3 text-sm font-semibold text-[#312c79]">Skills check passed. Your result is saved.</p>
          <Charter agreements={agreements} onChange={onAgreements} />
        </>
      ) : null}

      {current.id === "skills" && lockedUntil ? (
        <div className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-[#1c133b]">
          <p className="font-semibold">You can try again from {ukDateTime(lockedUntil)}</p>
          <p className="mt-1 text-[#5a5470]">
            You’ve had three tries without passing, so the check is paused for 24 hours. Use the time
            to re-read the training pages. Someone from Mundoria may also call to help.
          </p>
        </div>
      ) : current.id === "skills" && result && !result.passed ? (
        <div className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-[#1c133b]">
          <p className="font-semibold">
            You scored {result.score}/{result.total}. You need {SKILLS_EXAM_PASS_SCORE} to pass.
          </p>
          {result.weakTopics.length ? (
            <>
              <p className="mt-2 text-[#5a5470]">Have another look at:</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {result.weakTopics.map((item) => (
                  <li key={item.topic}>
                    <span className="font-medium">{item.topic}</span>
                    {item.help ? <span className="text-[#5a5470]">: {item.help}</span> : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <p className="mt-2 text-[#5a5470]">
            {result.triesLeft === 1
              ? "You have 1 try left before the check pauses for 24 hours."
              : `You have ${result.triesLeft} tries left before the check pauses for 24 hours.`}
          </p>
        </div>
      ) : null}

      {pageError ? (
        <div className="mt-4">
          <FieldError message={pageError} />
        </div>
      ) : null}
      {error ? (
        <div className="mt-4">
          <FieldError message={error} />
        </div>
      ) : null}

      <div className="mt-6 flex items-center gap-4">
        {!examPassed ? (
          <button
            className="text-sm font-medium text-[#6f6a82] transition hover:text-[#1c133b] disabled:opacity-40"
            disabled={page === 0 || checking}
            onClick={() => {
              setPageError(null);
              setPage((value) => Math.max(value - 1, 0));
            }}
            type="button"
          >
            Previous
          </button>
        ) : null}
        {current.id !== "charter" ? (
          <button
            className="ml-auto text-sm font-semibold text-[#312c79] transition hover:text-[#1c133b] disabled:opacity-40"
            disabled={checking || (current.id === "skills" && Boolean(lockedUntil) && !examPassed)}
            onClick={() => void goNext()}
            type="button"
          >
            {checking ? "Checking…" : current.id === "skills" && !examPassed ? "Check answers →" : "Next →"}
          </button>
        ) : (
          <p className="ml-auto text-sm text-[#6f6a82]">
            Tick every agreement, then save and return to your checklist.
          </p>
        )}
      </div>
    </div>
  );
}

function Intro() {
  return (
    <div className="mt-5 space-y-4 text-sm leading-6 text-[#3d3654]">
      <p>
        You work with Mundoria as a self-employed cleaner. Mundoria finds
        customers, takes payment, and handles support. You choose which offers
        to accept. This is a partnership, not a job with Mundoria.
      </p>
      <p>Read these before the questions:</p>
      <ul className="list-disc space-y-2 pl-5">
        <li>Offers arrive in the Mundoria Pro app. Accept or decline before the respond-by time.</li>
        <li>You do the visit yourself. Do not send someone else.</li>
        <li>
          Bring suitable products and tools unless the booking says the customer
          will provide them.
        </li>
        <li>
          Agree priorities before you start. If you will run out of time, say so
          before adding hours.
        </li>
        <li>Do not use bleach, or treat delicate surfaces, unless the customer has agreed.</li>
        <li>Keep payment and future bookings on Mundoria.</li>
        <li>If something is damaged, tell Mundoria in the app as soon as you can.</li>
        <li>A clear DBS check is required before you work in someone’s home.</li>
      </ul>
    </div>
  );
}

function QuestionField({
  answer,
  index,
  onChange,
  question,
}: {
  answer: SkillsExamAnswer | undefined;
  index: number;
  onChange: (next: SkillsExamAnswer) => void;
  question: SkillsExamQuestion;
}) {
  const multi = Boolean(question.multi);
  const selected = Array.isArray(answer) ? answer : [];

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-[#1c133b]">
        {index + 1}. {question.prompt}
      </legend>
      {question.selectLabel ? (
        <p className="text-xs text-[#8b84a8]">{question.selectLabel}</p>
      ) : null}
      {question.options.map((option, optionIndex) => {
        const checked = multi
          ? selected.includes(optionIndex)
          : answer === optionIndex;
        return (
          <label
            className="flex cursor-pointer items-start gap-3 text-sm text-[#3d3654]"
            key={option}
          >
            <input
              checked={checked}
              className="sr-only"
              name={multi ? undefined : question.id}
              onChange={() => {
                if (!multi) {
                  onChange(optionIndex);
                  return;
                }
                const next = selected.includes(optionIndex)
                  ? selected.filter((value) => value !== optionIndex)
                  : [...selected, optionIndex];
                onChange(next);
              }}
              type={multi ? "checkbox" : "radio"}
              value={optionIndex}
            />
            <span
              aria-hidden
              className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 border-[#1c133b] bg-transparent"
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full bg-[#1c133b] transition",
                  checked ? "scale-100 opacity-100" : "scale-0 opacity-0",
                )}
              />
            </span>
            <span>{option}</span>
          </label>
        );
      })}
    </fieldset>
  );
}

function Charter({
  agreements,
  onChange,
}: {
  agreements: boolean[];
  onChange: (next: boolean[]) => void;
}) {
  return (
    <div className="mt-5 space-y-4 text-sm leading-6 text-[#3d3654]">
      <p className="font-medium text-[#1c133b]">Please read this carefully before you continue.</p>
      <p>
        Mundoria supports your work. Mundoria is not your employer. Mundoria
        finds customers, collects payment, and handles customer support. Job
        offers come through the Mundoria Pro app for the services, times, and
        areas you set. Accepting an offer is your choice. Customers can book
        you again after a visit. Payouts go to your bank, weekly or monthly,
        through Mundoria.
      </p>
      <div className="space-y-3">
        {CHARTER_AGREEMENTS.map((label, index) => (
          <label className="flex cursor-pointer items-start gap-3" key={label}>
            <OnboardingCheckbox
              checked={Boolean(agreements[index])}
              onCheckedChange={(checked) => {
                const next = CHARTER_AGREEMENTS.map(
                  (_, item) => agreements[item] ?? false,
                );
                next[index] = checked;
                onChange(next);
              }}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
