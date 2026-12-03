"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ConfirmModal } from "@/components/shared/confirm-modal";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * Approve or reject an approval request (ADM-24.01). Approval executes
 * the stored action straight away; the server refuses self-approval.
 */
export function ApprovalActions({
  requestId,
  summary,
}: {
  requestId: string;
  summary: string;
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const [mode, setMode] = useState<"approved" | "rejected" | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function decide() {
    if (!mode) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/approvals/${requestId}/decide`, {
        body: JSON.stringify({ decision: mode, reason }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        request?: { execution_error?: string | null; status?: string };
      };
      if (!response.ok) {
        throw new Error(result.error ?? "Couldn't record that decision.");
      }
      if (result.request?.status === "execution_failed") {
        setError(
          result.request.execution_error ??
            "Approved, but the action couldn't be completed.",
        );
        return;
      }
      success({
        kind: "updated",
        note:
          mode === "approved"
            ? "Done — the requester has been told."
            : "Rejected — the requester has been told why.",
        title: mode === "approved" ? "Approved and completed" : "Request rejected",
      });
      setMode(null);
      setReason("");
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Couldn't record that decision.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex shrink-0 gap-2">
      <Button onClick={() => setMode("approved")} size="sm" type="button">
        Approve
      </Button>
      <Button
        onClick={() => setMode("rejected")}
        size="sm"
        type="button"
        variant="outline"
      >
        Reject
      </Button>
      {mode ? (
        <ConfirmModal
          action={mode === "approved" ? "Approve and run it" : "Reject request"}
          confirmDisabled={busy || (mode === "rejected" && reason.trim().length < 3)}
          description={
            mode === "approved"
              ? `${summary} Approving runs it straight away — there is no second step.`
              : `${summary} Nothing will happen, and the requester is told why.`
          }
          onCancel={() => {
            setMode(null);
            setReason("");
            setError("");
          }}
          onConfirm={decide}
          title={mode === "approved" ? "Approve this request?" : "Reject this request?"}
          variant={mode === "rejected" ? "destructive" : "default"}
        >
          <div className="space-y-2 text-sm">
            <Input
              onChange={(event) => setReason(event.target.value)}
              placeholder={
                mode === "rejected"
                  ? "Reason for rejecting (required)"
                  : "Note for the audit trail (optional)"
              }
              value={reason}
            />
            {error ? <p className="text-red-700">{error}</p> : null}
          </div>
        </ConfirmModal>
      ) : null}
    </div>
  );
}
