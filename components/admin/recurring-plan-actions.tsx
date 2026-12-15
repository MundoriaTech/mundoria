"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { CustomSeriesDates } from "@/components/admin/custom-series-dates";
import { ActionError } from "@/components/shared/action-error";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type CleanerOption = { id: string; name: string };

export function RecurringPlanActions({
  cleaners,
  editCustomDates,
  openVisits,
  pattern,
  pauseEndsOn,
  pauseStartsOn,
  preferSameCleaner,
  preferredCleanerId,
  rootId,
}: {
  cleaners: CleanerOption[];
  editCustomDates?: { startOpen: boolean };
  openVisits: Array<{ id: string; label: string }>;
  pattern: string | null;
  pauseEndsOn: string | null;
  pauseStartsOn: string | null;
  preferSameCleaner: boolean;
  preferredCleanerId: string | null;
  rootId: string;
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [startsOn, setStartsOn] = useState(pauseStartsOn ?? "");
  const [endsOn, setEndsOn] = useState(pauseEndsOn ?? "");
  const [skipVisitId, setSkipVisitId] = useState(openVisits[0]?.id ?? "");
  const [cancelReason, setCancelReason] = useState("");
  const [nextPattern, setNextPattern] = useState(
    pattern === "fortnightly" || pattern === "monthly" || pattern === "weekly"
      ? pattern
      : "weekly",
  );
  const [sameCleaner, setSameCleaner] = useState(preferSameCleaner);
  const [preferredId, setPreferredId] = useState(preferredCleanerId ?? "");

  async function run(action: string, body: Record<string, unknown>) {
    setError(null);
    setBusy(action);
    const response = await fetch(`/api/admin/recurring-plans/${rootId}/actions`, {
      body: JSON.stringify({ action, ...body }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json()) as { error?: string };
    setBusy(null);
    if (!response.ok) {
      setError(result.error ?? "That action could not be completed.");
      return;
    }
    success({
      kind: "saved",
      note: "The series plan is updated.",
      title: "Series updated",
    });
    router.refresh();
  }

  const paused = Boolean(pauseStartsOn && pauseEndsOn);
  const frequencyLocked = pattern === "custom";

  return (
    <section className="space-y-5 rounded-[1.25rem] border border-[#EDEAF5] bg-white p-4 shadow-[0_4px_12px_rgba(82,64,150,0.05)] sm:p-5">
      <div>
        <h2 className="text-base font-semibold text-[#1E1848]">Series controls</h2>
        <p className="mt-1 text-sm text-[#5a5470]">
          Pause, skip, cancel remaining visits, change frequency, or set a preferred cleaner.
        </p>
      </div>

      {error ? <ActionError message={error} title="Couldn’t update series" /> : null}

      {editCustomDates ? <CustomSeriesDates rootId={rootId} startOpen={editCustomDates.startOpen} /> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1.5 text-sm">
          <span className="font-medium text-[#1E1848]">Pause from</span>
          <Input
            onChange={(event) => setStartsOn(event.target.value)}
            type="date"
            value={startsOn}
          />
        </label>
        <label className="space-y-1.5 text-sm">
          <span className="font-medium text-[#1E1848]">Pause until</span>
          <Input
            onChange={(event) => setEndsOn(event.target.value)}
            type="date"
            value={endsOn}
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={Boolean(busy) || !startsOn || !endsOn}
          onClick={() => void run("pause", { endsOn, startsOn })}
          type="button"
          variant="outline"
        >
          {busy === "pause" ? "Pausing…" : "Pause series"}
        </Button>
        {paused ? (
          <Button
            disabled={Boolean(busy)}
            onClick={() => void run("resume", {})}
            type="button"
            variant="outline"
          >
            {busy === "resume" ? "Resuming…" : "End pause"}
          </Button>
        ) : null}
      </div>

      <div className="border-t border-[#EDEAF5] pt-4">
        <label className="space-y-1.5 text-sm">
          <span className="font-medium text-[#1E1848]">Skip one open visit</span>
          <select
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            disabled={!openVisits.length}
            onChange={(event) => setSkipVisitId(event.target.value)}
            value={skipVisitId}
          >
            {!openVisits.length ? (
              <option value="">No open visits</option>
            ) : (
              openVisits.map((visit) => (
                <option key={visit.id} value={visit.id}>
                  {visit.label}
                </option>
              ))
            )}
          </select>
        </label>
        <Button
          className="mt-2"
          disabled={Boolean(busy) || !skipVisitId}
          onClick={() => void run("skip", { visitId: skipVisitId })}
          type="button"
          variant="outline"
        >
          {busy === "skip" ? "Skipping…" : "Skip visit"}
        </Button>
      </div>

      <div className="border-t border-[#EDEAF5] pt-4">
        <label className="space-y-1.5 text-sm">
          <span className="font-medium text-[#1E1848]">Frequency</span>
          <select
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            disabled={frequencyLocked}
            onChange={(event) =>
              setNextPattern(event.target.value as "weekly" | "fortnightly" | "monthly")
            }
            value={nextPattern}
          >
            <option value="weekly">Weekly</option>
            <option value="fortnightly">Fortnightly</option>
            <option value="monthly">Monthly</option>
          </select>
        </label>
        <Button
          className="mt-2"
          disabled={Boolean(busy) || frequencyLocked || nextPattern === pattern}
          onClick={() => void run("change_frequency", { pattern: nextPattern })}
          type="button"
          variant="outline"
        >
          {busy === "change_frequency" ? "Updating…" : "Change frequency"}
        </Button>
        {frequencyLocked ? (
          <p className="mt-2 text-xs text-[#5a5470]">
            This plan uses dates chosen on the calendar.
          </p>
        ) : null}
      </div>

      <div className="border-t border-[#EDEAF5] pt-4 space-y-3">
        <label className="flex items-center gap-2 text-sm font-medium text-[#1E1848]">
          <input
            checked={sameCleaner}
            onChange={(event) => setSameCleaner(event.target.checked)}
            type="checkbox"
          />
          Prefer the same cleaner for future visits
        </label>
        <label className="space-y-1.5 text-sm">
          <span className="font-medium text-[#1E1848]">Preferred cleaner</span>
          <select
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            onChange={(event) => setPreferredId(event.target.value)}
            value={preferredId}
          >
            <option value="">None</option>
            {cleaners.map((cleaner) => (
              <option key={cleaner.id} value={cleaner.id}>
                {cleaner.name}
              </option>
            ))}
          </select>
        </label>
        <Button
          disabled={Boolean(busy)}
          onClick={() =>
            void run("set_cleaner_preference", {
              preferSameCleaner: sameCleaner,
              preferredCleanerId: preferredId || null,
            })
          }
          type="button"
          variant="outline"
        >
          {busy === "set_cleaner_preference" ? "Saving…" : "Save cleaner preference"}
        </Button>
      </div>

      <div className="border-t border-[#EDEAF5] pt-4">
        <label className="space-y-1.5 text-sm">
          <span className="font-medium text-[#1E1848]">Cancel remaining visits</span>
          <Input
            onChange={(event) => setCancelReason(event.target.value)}
            placeholder="Reason (required)"
            value={cancelReason}
          />
        </label>
        <Button
          className="mt-2"
          disabled={Boolean(busy) || cancelReason.trim().length < 3}
          onClick={() => void run("cancel_series", { reason: cancelReason.trim() })}
          type="button"
          variant="destructive"
        >
          {busy === "cancel_series" ? "Cancelling…" : "Cancel remaining series"}
        </Button>
      </div>
    </section>
  );
}
