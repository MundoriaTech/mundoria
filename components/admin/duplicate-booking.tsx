"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ActionError } from "@/components/shared/action-error";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";

export function DuplicateBooking({
  bookingId,
  customerName,
}: {
  bookingId: string;
  customerName: string;
}) {
  const router = useRouter();
  const { confirm, success } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [resumePath, setResumePath] = useState<string | null>(null);

  async function prepare() {
    const ok = await confirm({
      action: "Prepare rebook",
      description: `Copies the service, address and preferences into a new draft for ${customerName}. They pick a new date and pay at today's prices — the old payment is never reused.`,
      title: "Duplicate this booking?",
    });
    if (!ok) return;

    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/admin/bookings/${bookingId}/duplicate`, {
        method: "POST",
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        resumePath?: string;
        resumeUrl?: string;
      };
      if (!response.ok) {
        setMessage(result.error ?? "Couldn't prepare the rebook.");
        return;
      }
      setResumePath(result.resumePath ?? null);
      success({
        kind: "done",
        note: "Open the draft link to finish scheduling and checkout.",
        title: "Rebook draft ready",
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border bg-card p-5">
      <h2 className="font-semibold">Duplicate / rebook</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Start a fresh booking with the same scope. Checkout quotes at current
        prices and creates a new card authorisation.
      </p>
      <Button
        className="mt-4 min-h-11 w-full"
        disabled={busy}
        onClick={() => void prepare()}
      >
        {busy ? "Preparing…" : "Prepare rebook draft"}
      </Button>
      {resumePath ? (
        <a
          className="mt-3 block text-sm font-semibold text-[#524096] hover:underline"
          href={resumePath}
          rel="noreferrer"
          target="_blank"
        >
          Open draft for customer
        </a>
      ) : null}
      {message ? (
        <div className="mt-3">
          <ActionError message={message} title="Couldn't prepare rebook" />
        </div>
      ) : null}
    </section>
  );
}
