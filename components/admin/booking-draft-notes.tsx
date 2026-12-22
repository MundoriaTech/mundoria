"use client";

import { useState } from "react";

import { useFeedback } from "@/components/shared/feedback-provider";
import { ukDateTime } from "@/lib/admin/format";

export type BookingDraftNote = {
  authorName: string;
  body: string;
  createdAt: string;
  id: string;
};

const SHOWN = 2;

/** Staff notes on one abandoned booking: newest first, with a small form to add one. */
export function BookingDraftNotes({ draftId, notes: initial }: { draftId: string; notes: BookingDraftNote[] }) {
  const { success } = useFeedback();
  const [notes, setNotes] = useState(initial);
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/booking-drafts/${draftId}/notes`, {
        body: JSON.stringify({ body: body.trim() }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        note?: { body: string; created_at: string; id: string };
      };
      if (!response.ok || !result.note) {
        setError(result.error ?? "Couldn't save the note. Try again.");
        return;
      }
      setNotes((current) => [
        { authorName: "You", body: result.note!.body, createdAt: result.note!.created_at, id: result.note!.id },
        ...current,
      ]);
      setBody("");
      setOpen(false);
      success({ kind: "done", title: "Note saved" });
    } finally {
      setBusy(false);
    }
  }

  const visible = showAll ? notes : notes.slice(0, SHOWN);

  return (
    <div className="w-60 text-sm">
      {visible.length ? (
        <ul className="space-y-2">
          {visible.map((note) => (
            <li className="rounded-md bg-muted/60 px-2 py-1.5" key={note.id}>
              <p className="whitespace-pre-wrap break-words">{note.body}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {note.authorName} · {ukDateTime(note.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
      {notes.length > SHOWN ? (
        <button
          className="mt-1 text-xs font-medium text-[#6a45b8] hover:underline"
          onClick={() => setShowAll((value) => !value)}
          type="button"
        >
          {showAll ? "Show fewer" : `Show all ${notes.length} notes`}
        </button>
      ) : null}
      {open ? (
        <div className="mt-2">
          <textarea
            aria-label="Note"
            autoFocus
            className="min-h-[72px] w-full rounded-md border bg-white px-2 py-1.5 text-sm"
            maxLength={2000}
            onChange={(event) => setBody(event.target.value)}
            placeholder="e.g. Called, will book in January"
            value={body}
          />
          {error ? <p className="mt-1 text-xs text-[#9a3412]">{error}</p> : null}
          <div className="mt-1.5 flex gap-3 text-xs font-medium">
            <button
              className="rounded-md bg-primary px-2.5 py-1 text-primary-foreground disabled:opacity-50"
              disabled={busy || !body.trim()}
              onClick={() => void save()}
              type="button"
            >
              {busy ? "Saving…" : "Save note"}
            </button>
            <button
              className="text-muted-foreground hover:underline"
              onClick={() => {
                setOpen(false);
                setError("");
              }}
              type="button"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          className={`${notes.length ? "mt-1.5" : ""} text-xs font-medium text-[#6a45b8] hover:underline`}
          onClick={() => setOpen(true)}
          type="button"
        >
          + Add note
        </button>
      )}
    </div>
  );
}
