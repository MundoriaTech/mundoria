"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { BookingPaymentConsole } from "@/lib/payments/console";

/**
 * Payment console actions (ADM-11.01). Impossible actions are disabled
 * with the reason shown; every action needs a note for the audit trail.
 * Refunds go through /api/payments/refund, which enforces the finance
 * permission and the ADM-24.01 approval threshold.
 */
export function PaymentConsoleActions({
  actions,
  bookingId,
  canRefundMoney,
}: {
  actions: BookingPaymentConsole["actions"];
  bookingId: string;
  canRefundMoney: boolean;
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const [note, setNote] = useState("");
  const [refundPounds, setRefundPounds] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const noteReady = note.trim().length >= 3;

  async function post(url: string, body: Record<string, unknown>) {
    const response = await fetch(url, {
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json().catch(() => ({}))) as {
      error?: string;
      status?: string;
    };
    return { ok: response.ok, result, status: response.status };
  }

  async function run(
    action:
      | "retry_authorisation"
      | "capture_now"
      | "release_hold"
      | "send_payment_link"
      | "write_off",
    doneTitle: string,
  ) {
    setBusy(true);
    setError("");
    try {
      const { ok, result, status } = await post(
        `/api/admin/bookings/${bookingId}/payment`,
        { action, note: note.trim() },
      );
      if (status === 202 || result.status === "pending_approval") {
        success({
          kind: "sent",
          note: "A second admin needs to approve it in Approvals before the write-off is recorded.",
          title: "Write-off sent for approval",
        });
        setNote("");
        router.refresh();
        return;
      }
      if (!ok) throw new Error(result.error ?? "That didn't go through.");
      success({ kind: "updated", title: doneTitle });
      setNote("");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That didn't go through.");
    } finally {
      setBusy(false);
    }
  }

  async function refund() {
    setBusy(true);
    setError("");
    try {
      const amount = refundPounds.trim()
        ? Math.round(Number(refundPounds) * 100)
        : undefined;
      if (amount !== undefined && (!Number.isFinite(amount) || amount <= 0)) {
        throw new Error("Enter a refund amount in pounds, or leave it blank for a full refund.");
      }
      const { ok, result, status } = await post("/api/payments/refund", {
        amount,
        booking_id: bookingId,
        reason: note.trim(),
      });
      if (status === 202 || result.status === "pending_approval") {
        success({
          kind: "sent",
          note: "A second admin needs to approve it in Approvals before the money moves.",
          title: "Refund sent for approval",
        });
        setNote("");
        router.refresh();
        return;
      }
      if (!ok) throw new Error(result.error ?? "The refund didn't go through.");
      success({ kind: "updated", title: "Refund issued" });
      setNote("");
      setRefundPounds("");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The refund didn't go through.");
    } finally {
      setBusy(false);
    }
  }

  const unavailableReasons = [
    !actions.retryAuthorisation.ok
      ? `Retry authorisation: ${actions.retryAuthorisation.reason}`
      : null,
    !actions.captureNow.ok ? `Capture now: ${actions.captureNow.reason}` : null,
    !actions.releaseHold.ok
      ? `Release hold: ${actions.releaseHold.reason}`
      : null,
    !actions.sendPaymentLink.ok
      ? `Send payment link: ${actions.sendPaymentLink.reason}`
      : null,
    canRefundMoney && !actions.writeOff.ok
      ? `Write off: ${actions.writeOff.reason}`
      : null,
    canRefundMoney && !actions.refund.ok
      ? `Refund: ${actions.refund.reason}`
      : null,
  ].filter(Boolean) as string[];

  return (
    <div className="mt-4 border-t pt-4">
      <Input
        onChange={(event) => setNote(event.target.value)}
        placeholder="Required note for the audit trail"
        value={note}
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          disabled={busy || !noteReady || !actions.retryAuthorisation.ok}
          onClick={() => void run("retry_authorisation", "Authorisation retried")}
          size="sm"
          type="button"
          variant="outline"
        >
          Retry authorisation
        </Button>
        <Button
          disabled={busy || !noteReady || !actions.captureNow.ok}
          onClick={() => void run("capture_now", "Payment captured")}
          size="sm"
          type="button"
        >
          Capture now
        </Button>
        <Button
          disabled={busy || !noteReady || !actions.releaseHold.ok}
          onClick={() => void run("release_hold", "Card hold released")}
          size="sm"
          type="button"
          variant="outline"
        >
          Release hold
        </Button>
        <Button
          disabled={busy || !noteReady || !actions.sendPaymentLink.ok}
          onClick={() => void run("send_payment_link", "Payment link emailed")}
          size="sm"
          type="button"
          variant="outline"
        >
          Send payment link
        </Button>
        {canRefundMoney ? (
          <>
            <Button
              disabled={busy || !noteReady || !actions.writeOff.ok}
              onClick={() => void run("write_off", "Write-off requested")}
              size="sm"
              type="button"
              variant="outline"
            >
              Write off
            </Button>
            <span className="flex items-center gap-2">
              <span className="relative">
                <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                  £
                </span>
                <Input
                  className="h-8 w-24 pl-5 text-sm"
                  inputMode="decimal"
                  onChange={(event) => setRefundPounds(event.target.value)}
                  placeholder="Full"
                  value={refundPounds}
                />
              </span>
              <Button
                disabled={busy || !noteReady || !actions.refund.ok}
                onClick={() => void refund()}
                size="sm"
                type="button"
                variant="destructive"
              >
                Refund
              </Button>
            </span>
          </>
        ) : null}
      </div>
      {unavailableReasons.length ? (
        <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
          {unavailableReasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}
    </div>
  );
}
