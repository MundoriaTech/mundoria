"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ActionError } from "@/components/shared/action-error";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { ukDateTime } from "@/lib/admin/format";

export type InternalNoteRow = {
  authorName: string;
  body: string;
  createdAt: string;
  id: string;
};

export function CustomerInternalNotes({
  customerId,
  notes: initialNotes,
}: {
  customerId: string;
  notes: InternalNoteRow[];
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const [body, setBody] = useState("");
  const [notes, setNotes] = useState(initialNotes);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/admin/customers/${customerId}/notes`, {
        body: JSON.stringify({ body: body.trim() }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        note?: { body: string; created_at: string; id: string };
      };
      if (!response.ok || !result.note) {
        setMessage(result.error ?? "Couldn't save the note.");
        return;
      }
      setNotes((current) => [
        {
          authorName: "You",
          body: result.note!.body,
          createdAt: result.note!.created_at,
          id: result.note!.id,
        },
        ...current,
      ]);
      setBody("");
      success({ kind: "done", title: "Note saved" });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">Internal notes</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Visible to support and above. Notes are append-only and audited.
      </p>
      <textarea
        className="mt-4 min-h-[96px] w-full rounded-md border bg-white px-3 py-2 text-sm"
        onChange={(event) => setBody(event.target.value)}
        placeholder="Add a note for the next person who helps this customer"
        value={body}
      />
      <Button
        className="mt-3 min-h-11"
        disabled={busy || body.trim().length < 1}
        onClick={() => void submit()}
      >
        {busy ? "Saving…" : "Add note"}
      </Button>
      {message ? (
        <div className="mt-3">
          <ActionError message={message} title="Couldn't save note" />
        </div>
      ) : null}
      {notes.length ? (
        <ul className="mt-4 divide-y text-sm">
          {notes.map((note) => (
            <li className="py-2.5" key={note.id}>
              <p className="whitespace-pre-wrap">{note.body}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {note.authorName} · {ukDateTime(note.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">No notes yet.</p>
      )}
    </section>
  );
}
