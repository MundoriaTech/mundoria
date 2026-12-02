"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";

export function RetryPayoutButton({ payoutId }: { payoutId: string }) {
  const router = useRouter();
  const { confirm, error: showError, success } = useFeedback();
  const [working, setWorking] = useState(false);

  async function retry() {
    const ok = await confirm({
      action: "Retry payout",
      description: "This sends the unpaid bookings in this payout to the cleaner's Stripe account now.",
      title: "Retry this payout?",
      variant: "default",
    });
    if (!ok) return;
    setWorking(true);
    const response = await fetch(`/api/admin/payouts/${payoutId}/retry`, { method: "POST" });
    const result = (await response.json().catch(() => ({}))) as { error?: string };
    setWorking(false);
    if (!response.ok) {
      showError({ description: result.error ?? "Stripe didn't accept the transfer.", title: "Payout still failed" });
      router.refresh();
      return;
    }
    success({ kind: "done", note: "The cleaner will see it in Stripe shortly.", title: "Payout sent" });
    router.refresh();
  }

  return (
    <Button disabled={working} onClick={() => void retry()}>
      {working ? "Sending…" : "Retry payout"}
    </Button>
  );
}
