"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ActionError } from "@/components/shared/action-error";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { openInfoRequest } from "@/lib/cleaner/info-request";

/**
 * Shows the cleaner what Mundoria asked for and lets them reply. Uploading
 * a document from their profile also answers it.
 */
export function InfoRequestCard({
  flags,
}: {
  flags: Record<string, unknown> | null | undefined;
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const request = openInfoRequest(flags);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!request) return null;

  async function send() {
    setBusy(true);
    setError(null);
    const response = await fetch("/api/cleaner/info-request", {
      body: JSON.stringify({ message: reply }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!response.ok) {
      setError(result.error ?? "Couldn’t send your reply. Try again.");
      return;
    }
    success({
      kind: "done",
      note: "Mundoria has your reply and will pick it up.",
      title: "Reply sent",
    });
    setReply("");
    router.refresh();
  }

  return (
    <section className="rounded-[18px] border border-amber-300 bg-amber-50 p-4 text-[#1c133b] sm:p-5">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-900">
        Mundoria needs something from you
      </p>
      <p className="mt-2 whitespace-pre-line text-[15px] leading-6">{request.note}</p>
      <p className="mt-2 text-[13px] leading-5 text-[#5a5470]">
        Reply below, or upload a new document from your profile if that&apos;s what&apos;s needed.
      </p>
      <textarea
        aria-label="Your reply"
        className="mt-3 min-h-[88px] w-full rounded-xl border border-[#e8e0d0] bg-white p-3 text-sm outline-none focus:border-[#6a45b8]"
        maxLength={2000}
        onChange={(event) => setReply(event.target.value)}
        placeholder="Write your reply"
        value={reply}
      />
      {error ? <ActionError message={error} title="Couldn’t send this" /> : null}
      <Button
        className="mt-2 h-10 rounded-full px-5"
        disabled={busy || reply.trim().length < 2}
        onClick={() => void send()}
        type="button"
      >
        {busy ? "Sending…" : "Send reply"}
      </Button>
    </section>
  );
}
