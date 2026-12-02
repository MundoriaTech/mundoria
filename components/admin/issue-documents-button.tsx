"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";

export function IssueDocumentsButton() {
  const router = useRouter();
  const { confirm, error: showError, success } = useFeedback();
  const [working, setWorking] = useState(false);

  async function run() {
    const ok = await confirm({
      action: "Issue documents",
      description:
        "Issues every invoice, statement, commission invoice and credit note that's due and missing. Numbers are permanent once issued.",
      title: "Issue missing documents now?",
      variant: "default",
    });
    if (!ok) return;
    setWorking(true);
    const response = await fetch("/api/admin/finance/documents/sweep", { method: "POST" });
    const result = (await response.json().catch(() => ({}))) as {
      cancellation?: number;
      credit?: number;
      error?: string;
      errors?: string[];
      visit?: number;
    };
    setWorking(false);
    if (!response.ok) {
      showError({ description: result.error ?? "Try again in a minute.", title: "Couldn't issue documents" });
      return;
    }
    const total = (result.visit ?? 0) + (result.cancellation ?? 0) + (result.credit ?? 0);
    success({
      kind: "done",
      note: result.errors?.length ? `${result.errors.length} couldn't be issued: ${result.errors.slice(0, 2).join("; ")}` : "Everything due has a document.",
      title: total === 1 ? "1 document issued" : `${total} documents issued`,
    });
    router.refresh();
  }

  return (
    <Button className="w-full sm:w-auto" disabled={working} onClick={() => void run()} variant="outline">
      {working ? "Issuing…" : "Issue missing documents"}
    </Button>
  );
}
