"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";

/** One-off: work out sales credit for bookings made before it was recorded. */
export function SalesAttributeButton({ count }: { count: number }) {
  const router = useRouter();
  const { success } = useFeedback();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const response = await fetch("/api/admin/sales/attribute", { method: "POST" });
        const result = (await response.json().catch(() => ({}))) as { done?: number };
        setBusy(false);
        success({ kind: "updated", note: `${result.done ?? 0} bookings worked out.`, title: "Sales credit updated" });
        router.refresh();
      }}
      size="sm"
      variant="outline"
    >
      {busy ? "Working…" : `Work out ${count} past booking${count === 1 ? "" : "s"}`}
    </Button>
  );
}
