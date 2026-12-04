"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ActionError } from "@/components/shared/action-error";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import type { CleanerPerformanceSnapshot } from "@/lib/admin/cleaner-performance";

function pct(value: number | null) {
  if (value == null || Number.isNaN(value)) return "—";
  return `${value.toFixed(1)}%`;
}

function score(value: number | null) {
  if (value == null || Number.isNaN(value)) return "—";
  return value.toFixed(1);
}

function monthLabel(iso: string) {
  return new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", {
    month: "long",
    timeZone: "UTC",
    year: "numeric",
  });
}

export function CleanerPerformancePanel({
  snapshot,
}: {
  snapshot: CleanerPerformanceSnapshot;
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function recalculate() {
    setError(null);
    setBusy(true);
    const response = await fetch("/api/admin/calculate-scores", { method: "POST" });
    const result = (await response.json()) as { error?: string };
    setBusy(false);
    if (!response.ok) {
      setError(result.error ?? "Scores could not be recalculated.");
      return;
    }
    success({
      kind: "saved",
      note: "Monthly scores and cleaner-fault counts were refreshed.",
      title: "Scores recalculated",
    });
    router.refresh();
  }

  return (
    <section className="rounded-[1.25rem] border border-[#EDEAF5] bg-white p-4 shadow-[0_4px_12px_rgba(82,64,150,0.05)] sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#1E1848]">
            Performance (fault-attributed)
          </h2>
          <p className="mt-1 text-sm text-[#5a5470]">
            Cancellation score and matching reliability only count cancels blamed on
            the cleaner. Customer and platform cancels are excluded.
          </p>
        </div>
        <Button
          disabled={busy}
          onClick={() => void recalculate()}
          type="button"
          variant="outline"
        >
          {busy ? "Recalculating…" : "Recalculate scores"}
        </Button>
      </div>

      {error ? (
        <div className="mt-3">
          <ActionError message={error} title="Couldn’t recalculate" />
        </div>
      ) : null}

      <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Performance score" value={score(snapshot.performanceScore)} />
        <Stat label="Rating" value={score(snapshot.rating)} />
        <Stat label="On-time" value={pct(snapshot.onTimeRate)} />
        <Stat label="Acceptance" value={pct(snapshot.acceptanceRate)} />
        <Stat
          label="Matching reliability"
          value={`${snapshot.matchingReliability}`}
        />
        <Stat label="Cleaner-fault cancels" value={`${snapshot.cleanerFaultCancelCount}`} />
        <Stat label="No-shows" value={`${snapshot.noShowCount}`} />
        <Stat label="All cancels (any fault)" value={`${snapshot.totalCancels}`} />
      </dl>

      <div className="mt-5 grid gap-3 sm:grid-cols-4">
        <FaultCard label="Cleaner" value={snapshot.fault.cleaner} tone="warn" />
        <FaultCard label="Customer" value={snapshot.fault.customer} tone="muted" />
        <FaultCard label="Platform" value={snapshot.fault.platform} tone="muted" />
        <FaultCard
          label="Unspecified"
          value={snapshot.fault.unspecified}
          tone="muted"
        />
      </div>

      {snapshot.recentMonth ? (
        <p className="mt-4 text-sm text-[#5a5470]">
          Last scored month ({monthLabel(snapshot.recentMonth.month)}): score{" "}
          {score(snapshot.recentMonth.totalScore)}, cancel component{" "}
          {pct(snapshot.recentMonth.cancellationScore)}, jobs completed{" "}
          {snapshot.recentMonth.jobsCompleted ?? "—"}
          {snapshot.recentMonth.cleanerFaultCancels != null
            ? ` · cleaner-fault ${snapshot.recentMonth.cleanerFaultCancels}`
            : ""}
          {snapshot.recentMonth.customerFaultCancels != null
            ? ` · customer ${snapshot.recentMonth.customerFaultCancels}`
            : ""}
          {snapshot.recentMonth.platformFaultCancels != null
            ? ` · platform ${snapshot.recentMonth.platformFaultCancels}`
            : ""}
          .
        </p>
      ) : (
        <p className="mt-4 text-sm text-[#5a5470]">
          No monthly performance history yet. Recalculate to score the previous month.
        </p>
      )}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[#EDEAF5] bg-[#FAF9FC] px-3 py-3">
      <dt className="text-xs text-[#6f6a82]">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums text-[#1E1848]">
        {value}
      </dd>
    </div>
  );
}

function FaultCard({
  label,
  tone,
  value,
}: {
  label: string;
  tone: "muted" | "warn";
  value: number;
}) {
  return (
    <div
      className={`rounded-xl px-3 py-3 ${
        tone === "warn"
          ? "border border-amber-200 bg-amber-50"
          : "border border-[#EDEAF5] bg-[#FAF9FC]"
      }`}
    >
      <p className="text-xs text-[#6f6a82]">{label} fault</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-[#1E1848]">{value}</p>
    </div>
  );
}
