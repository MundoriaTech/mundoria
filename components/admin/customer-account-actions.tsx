"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ActionError } from "@/components/shared/action-error";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function CustomerAccountActions({
  closedAt,
  customerId,
  email,
  fullName,
  phone,
  restrictedAt,
  restrictedReason,
}: {
  closedAt: string | null;
  customerId: string;
  email: string;
  fullName: string;
  phone: string | null;
  restrictedAt: string | null;
  restrictedReason: string | null;
}) {
  const router = useRouter();
  const { confirm, success } = useFeedback();
  const [name, setName] = useState(fullName);
  const [nextEmail, setNextEmail] = useState(email);
  const [nextPhone, setNextPhone] = useState(phone ?? "");
  const [reason, setReason] = useState("");
  const [restrictReason, setRestrictReason] = useState("");
  const [closeReason, setCloseReason] = useState("");
  const [loserId, setLoserId] = useState("");
  const [mergeReason, setMergeReason] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const closed = Boolean(closedAt);
  const restricted = Boolean(restrictedAt);

  async function resend() {
    const ok = await confirm({
      action: "Send link",
      description:
        "Sends a Mundoria password reset email so they can sign in again.",
      title: "Resend recovery link?",
    });
    if (!ok) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(
        `/api/admin/customers/${customerId}/resend-auth`,
        { method: "POST" },
      );
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setMessage(result.error ?? "Couldn't send the email.");
        return;
      }
      success({ kind: "done", title: "Recovery email sent" });
    } finally {
      setBusy(false);
    }
  }

  async function saveContact() {
    const ok = await confirm({
      action: "Save contact",
      description: "The change is written to the audit trail with your reason.",
      title: "Update contact details?",
    });
    if (!ok) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/admin/customers/${customerId}/contact`, {
        body: JSON.stringify({
          email: nextEmail.trim(),
          fullName: name.trim(),
          phone: nextPhone.trim() || null,
          reason: reason.trim(),
        }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setMessage(result.error ?? "Couldn't update contact details.");
        return;
      }
      setReason("");
      success({ kind: "updated", title: "Contact details updated" });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function toggleRestrict() {
    const action = restricted ? "unrestrict" : "restrict";
    const ok = await confirm({
      action: restricted ? "Lift restriction" : "Restrict account",
      description: restricted
        ? "They will be able to place new bookings again."
        : "They will not be able to place new bookings until this is lifted.",
      title: restricted ? "Lift the restriction?" : "Restrict this account?",
      variant: restricted ? undefined : "destructive",
    });
    if (!ok) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(
        `/api/admin/customers/${customerId}/restrict`,
        {
          body: JSON.stringify({
            action,
            reason: restrictReason.trim(),
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        },
      );
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setMessage(result.error ?? "Couldn't update restriction.");
        return;
      }
      setRestrictReason("");
      success({
        kind: "updated",
        title: restricted ? "Restriction lifted" : "Account restricted",
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function closeAccount() {
    const ok = await confirm({
      action: "Close & anonymise",
      description:
        "Personal details are scrubbed; bookings and finance history stay. This cannot be undone from here.",
      title: "Close this account?",
      variant: "destructive",
    });
    if (!ok) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/admin/customers/${customerId}/close`, {
        body: JSON.stringify({ reason: closeReason.trim() }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setMessage(result.error ?? "Couldn't close the account.");
        return;
      }
      setCloseReason("");
      success({ kind: "done", title: "Account closed and anonymised" });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function merge() {
    const ok = await confirm({
      action: "Merge accounts",
      description:
        "History moves onto this profile. The duplicate is anonymised. Confirm they are the same person.",
      title: "Merge the duplicate into this account?",
      variant: "destructive",
    });
    if (!ok) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/admin/customers/${customerId}/merge`, {
        body: JSON.stringify({
          loserId: loserId.trim(),
          reason: mergeReason.trim(),
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setMessage(result.error ?? "Couldn't merge the accounts.");
        return;
      }
      setLoserId("");
      setMergeReason("");
      success({ kind: "done", title: "Accounts merged" });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">Account actions</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Recovery, contact edits, restrict, export, merge and closure
      </p>

      {restricted ? (
        <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Restricted{restrictedReason ? `: ${restrictedReason}` : ""}.
        </p>
      ) : null}
      {closed ? (
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          This account is closed and anonymised.
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          className="min-h-11"
          disabled={busy || closed}
          onClick={() => void resend()}
          variant="outline"
        >
          Resend password recovery link
        </Button>
        <a
          className="inline-flex min-h-11 items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent"
          href={`/api/admin/customers/${customerId}/data-export`}
        >
          Download data export
        </a>
      </div>

      {!closed ? (
        <div className="mt-6 space-y-3">
          <p className="text-sm font-semibold">Edit contact details</p>
          <Input
            onChange={(event) => setName(event.target.value)}
            placeholder="Full name"
            value={name}
          />
          <Input
            onChange={(event) => setNextEmail(event.target.value)}
            placeholder="Email"
            type="email"
            value={nextEmail}
          />
          <Input
            onChange={(event) => setNextPhone(event.target.value)}
            placeholder="Phone"
            value={nextPhone}
          />
          <Input
            onChange={(event) => setReason(event.target.value)}
            placeholder="Reason for the change (required)"
            value={reason}
          />
          <Button
            className="min-h-11 w-full sm:w-auto"
            disabled={busy || reason.trim().length < 3}
            onClick={() => void saveContact()}
          >
            Save contact details
          </Button>
        </div>
      ) : null}

      {!closed ? (
        <div className="mt-6 space-y-3">
          <p className="text-sm font-semibold">
            {restricted ? "Lift restriction" : "Restrict account"}
          </p>
          <Input
            onChange={(event) => setRestrictReason(event.target.value)}
            placeholder="Reason (required)"
            value={restrictReason}
          />
          <Button
            className="min-h-11 w-full sm:w-auto"
            disabled={busy || restrictReason.trim().length < 3}
            onClick={() => void toggleRestrict()}
            variant={restricted ? "outline" : "destructive"}
          >
            {restricted ? "Lift restriction" : "Restrict bookings"}
          </Button>
        </div>
      ) : null}

      {!closed ? (
        <div className="mt-6 space-y-3">
          <p className="text-sm font-semibold">Merge a duplicate into this account</p>
          <Input
            onChange={(event) => setLoserId(event.target.value)}
            placeholder="Duplicate customer UUID"
            value={loserId}
          />
          <Input
            onChange={(event) => setMergeReason(event.target.value)}
            placeholder="Why these are the same person (required)"
            value={mergeReason}
          />
          <Button
            className="min-h-11 w-full sm:w-auto"
            disabled={
              busy || loserId.trim().length < 8 || mergeReason.trim().length < 3
            }
            onClick={() => void merge()}
            variant="destructive"
          >
            Merge duplicate
          </Button>
        </div>
      ) : null}

      {!closed ? (
        <div className="mt-6 space-y-3">
          <p className="text-sm font-semibold">Close & anonymise</p>
          <Input
            onChange={(event) => setCloseReason(event.target.value)}
            placeholder="Reason (required)"
            value={closeReason}
          />
          <Button
            className="min-h-11 w-full sm:w-auto"
            disabled={busy || closeReason.trim().length < 3}
            onClick={() => void closeAccount()}
            variant="destructive"
          >
            Close account
          </Button>
        </div>
      ) : null}

      {message ? (
        <div className="mt-3">
          <ActionError message={message} title="Couldn't complete that" />
        </div>
      ) : null}
    </section>
  );
}
