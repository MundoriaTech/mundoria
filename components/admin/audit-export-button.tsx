"use client";

import { useState } from "react";

import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";

/**
 * Downloads the audit trail as CSV for the current filters (ADM-25.02).
 * Bulk exports come back as 202: they need an approval first, after
 * which clicking Export again downloads the file.
 */
export function AuditExportButton({ query }: { query: string }) {
  const { success } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function download() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/admin/audit/export${query ? `?${query}` : ""}`);
      if (response.status === 202) {
        success({
          kind: "done",
          note: "A second finance or management admin needs to approve this bulk export. Once approved, click Export again to download it.",
          title: "Export sent for approval",
        });
        return;
      }
      if (!response.ok) {
        const result = (await response.json().catch(() => ({}))) as { error?: string };
        setMessage(result.error ?? "Couldn't prepare the export.");
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `mundoria-audit-${new Date().toISOString().slice(0, 10)}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
      success({ kind: "done", note: "The CSV matches the filters on this page.", title: "Export downloaded" });
    } catch {
      setMessage("Couldn't prepare the export.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex items-center gap-3">
      {message ? <span className="text-sm text-red-700">{message}</span> : null}
      <Button disabled={busy} onClick={() => void download()} type="button" variant="outline">
        {busy ? "Preparing…" : "Export CSV"}
      </Button>
    </span>
  );
}
