"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { AvailabilityHoursEditor } from "@/components/shared/availability-hours-editor";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { availabilityIssue, shortTime, type AvailabilityDay } from "@/lib/cleaner/availability-hours";

const DEFAULT_START = "09:00";
const DEFAULT_END = "17:00";

/** Fill any missing day so the editor always shows the full week. */
function fullWeek(rows: AvailabilityDay[]) {
  return Array.from({ length: 7 }, (_, day) => {
    const row = rows.find((item) => item.day_of_week === day);
    return row
      ? { ...row, end_time: shortTime(row.end_time), start_time: shortTime(row.start_time) }
      : { day_of_week: day, end_time: DEFAULT_END, is_available: false, start_time: DEFAULT_START };
  });
}

export function CleanerAvailabilityEditor({
  availability,
  cleanerId,
}: {
  availability: AvailabilityDay[];
  cleanerId: string;
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const [initial, setInitial] = useState(() => fullWeek(availability));
  const [days, setDays] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = JSON.stringify(days) !== JSON.stringify(initial);

  async function save() {
    const issue = availabilityIssue(days);
    if (issue) {
      setError(issue);
      return;
    }
    setSaving(true);
    setError(null);
    const response = await fetch(`/api/admin/cleaners/${cleanerId}/availability`, {
      body: JSON.stringify({ days }),
      headers: { "Content-Type": "application/json" },
      method: "PUT",
    }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as { error?: string } | null;
    setSaving(false);
    if (!response?.ok) {
      setError(body?.error ?? "Could not save the hours. Try again.");
      return;
    }
    setInitial(days);
    success({ kind: "saved", note: "Matching uses the new hours straight away.", title: "Working hours saved" });
    router.refresh();
  }

  return (
    <section className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[#1c133b]">Working days and hours</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Jobs are only offered to this cleaner when the whole visit fits inside a ticked day&apos;s hours.
          </p>
        </div>
        <Button disabled={!changed || saving} onClick={() => void save()} type="button">
          {saving ? "Saving..." : "Save hours"}
        </Button>
      </div>
      <div className="mt-4">
        <AvailabilityHoursEditor days={days} disabled={saving} onChange={setDays} />
      </div>
      {error ? (
        <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-800" role="alert">{error}</p>
      ) : null}
    </section>
  );
}
