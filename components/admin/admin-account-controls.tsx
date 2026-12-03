"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ConfirmModal } from "@/components/shared/confirm-modal";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type ModalKind = "deactivate" | "reactivate" | "revoke" | null;

/**
 * Deactivate / reactivate / revoke-sessions controls for one admin
 * (ADM-23.02). Rendered for management admins on other people's rows.
 */
export function AdminAccountControls({
  adminId,
  deactivated,
  name,
}: {
  adminId: string;
  deactivated: boolean;
  name: string;
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const [modal, setModal] = useState<ModalKind>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  function close() {
    setModal(null);
    setNote("");
    setError("");
  }

  async function call(path: string, body?: Record<string, unknown>) {
    const res = await fetch(path, {
      body: body ? JSON.stringify(body) : undefined,
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setError(json.error ?? "Something went wrong. Try again.");
      return false;
    }
    return true;
  }

  return (
    <>
      {deactivated ? (
        <Button onClick={() => setModal("reactivate")} size="sm" variant="outline">
          Reactivate
        </Button>
      ) : (
        <>
          <Button onClick={() => setModal("revoke")} size="sm" variant="outline">
            Revoke sessions
          </Button>
          <Button
            className="text-red-700 hover:text-red-800"
            onClick={() => setModal("deactivate")}
            size="sm"
            variant="outline"
          >
            Deactivate
          </Button>
        </>
      )}

      {modal === "deactivate" ? (
        <ConfirmModal
          action="Deactivate admin"
          confirmDisabled={note.trim().length < 3}
          description={`${name} will be signed out everywhere and won't be able to sign in again. Their history stays in the audit trail. Their open action-centre items move to you, and any approval requests still waiting in their name are cancelled.`}
          onCancel={close}
          onConfirm={async () => {
            if (!(await call(`/api/admin/team/${adminId}/deactivate`, { reason: note }))) return;
            success({
              kind: "updated",
              note: `${name} can no longer sign in. Management has been notified.`,
              title: "Admin deactivated",
            });
            close();
            router.refresh();
          }}
          title={`Deactivate ${name}?`}
          variant="destructive"
        >
          <div className="space-y-2 text-sm">
            <Input
              onChange={(event) => setNote(event.target.value)}
              placeholder="Reason, e.g. left the company (required)"
              value={note}
            />
            {error ? <p className="text-red-700">{error}</p> : null}
          </div>
        </ConfirmModal>
      ) : null}

      {modal === "reactivate" ? (
        <ConfirmModal
          action="Reactivate admin"
          description={`${name} will be able to sign in again with their usual password and authenticator app.`}
          onCancel={close}
          onConfirm={async () => {
            if (!(await call(`/api/admin/team/${adminId}/reactivate`))) return;
            success({
              kind: "updated",
              note: `${name} can sign in again.`,
              title: "Admin reactivated",
            });
            close();
            router.refresh();
          }}
          title={`Reactivate ${name}?`}
        >
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
        </ConfirmModal>
      ) : null}

      {modal === "revoke" ? (
        <ConfirmModal
          action="Revoke sessions"
          description={`${name} will be signed out on every device straight away and will need to sign in again (password and authenticator code). Use this if a device is lost or shared.`}
          onCancel={close}
          onConfirm={async () => {
            if (!(await call(`/api/admin/team/${adminId}/revoke-sessions`))) return;
            success({
              kind: "updated",
              note: `${name} has been signed out everywhere.`,
              title: "Sessions revoked",
            });
            close();
            router.refresh();
          }}
          title={`Sign ${name} out everywhere?`}
        >
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
        </ConfirmModal>
      ) : null}
    </>
  );
}
