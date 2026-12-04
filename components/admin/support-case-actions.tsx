"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { SimpleSelect } from "@/components/ui/select";

export function SupportCaseActions({
  caseId,
  currentOwnerId,
  currentPriority,
  currentStatus,
  selfId,
}: {
  caseId: string;
  currentOwnerId: string | null;
  currentPriority: string;
  currentStatus: string;
  selfId: string;
}) {
  const router = useRouter();
  const [priority, setPriority] = useState(currentPriority);
  const [status, setStatus] = useState(currentStatus);
  const [summary, setSummary] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/cases/${caseId}`, {
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not update case.");
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">Case desk</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Assign, prioritise, and close without leaving the unified queue.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <SimpleSelect
          aria-label="Priority"
          className="h-11 rounded-md border-[#e8e8eb] capitalize"
          onChange={setPriority}
          options={["urgent", "high", "normal"].map((value) => ({
            label: value,
            value,
          }))}
          value={priority}
        />
        <SimpleSelect
          aria-label="Status"
          className="h-11 rounded-md border-[#e8e8eb] capitalize"
          onChange={setStatus}
          options={[
            "open",
            "pending_customer",
            "pending_internal",
            "resolved",
            "closed",
          ].map((value) => ({
            label: value.replaceAll("_", " "),
            value,
          }))}
          value={status}
        />
      </div>

      <textarea
        className="mt-3 min-h-[88px] w-full rounded-md border border-[#e8e8eb] px-3 py-2 text-sm"
        onChange={(event) => setSummary(event.target.value)}
        placeholder="Resolution summary (optional)"
        value={summary}
      />

      {error ? (
        <p className="mt-2 text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          className="h-11 rounded-md bg-[#1c133b] px-4 text-sm font-medium text-white disabled:opacity-60"
          disabled={busy}
          onClick={() =>
            void patch({
              priority,
              resolutionSummary: summary.trim() || null,
              status,
              touchFirstResponse: true,
            })
          }
          type="button"
        >
          Save case
        </button>
        <button
          className="h-11 rounded-md border border-[#e8e8eb] px-4 text-sm font-medium disabled:opacity-60"
          disabled={busy || currentOwnerId === selfId}
          onClick={() => void patch({ ownerId: selfId, touchFirstResponse: true })}
          type="button"
        >
          Assign to me
        </button>
        <button
          className="h-11 rounded-md border border-[#e8e8eb] px-4 text-sm font-medium disabled:opacity-60"
          disabled={busy || !currentOwnerId}
          onClick={() => void patch({ ownerId: null })}
          type="button"
        >
          Unassign
        </button>
      </div>
    </section>
  );
}
