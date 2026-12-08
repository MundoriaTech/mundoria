"use client";

import { Pin } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  CALLBACK_NOTE_EDIT_WINDOW_MS,
  CALLBACK_NOTE_MAX,
  type CallbackNote,
} from "@/lib/admin/callback-notes-shared";

/** One tap adds standard wording to the box; staff then edit the details. */
const QUICK_NOTES: { label: string; text: string }[] = [
  { label: "No answer", text: "No answer." },
  { label: "Left voicemail", text: "Left voicemail." },
  { label: "Call back at…", text: "Asked to call back at " },
  { label: "Out of area", text: "Out of area (postcode: )." },
  { label: "Booked, awaiting confirmation", text: "Booked for them, awaiting confirmation." },
  { label: "Actually a cleaner", text: "Actually a cleaner, passed to recruitment." },
];

const labelClass =
  "mb-1.5 block text-[12.3px] font-semibold uppercase tracking-[0.1em] text-[#5F5F66]";

function when(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    timeZone: "Europe/London",
  });
}

export function CallbackLeadNotes({
  initialNotes,
  leadId,
  viewerId,
}: {
  initialNotes: CallbackNote[];
  leadId: string;
  viewerId: string | null;
}) {
  const router = useRouter();
  const [notes, setNotes] = useState(initialNotes);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");

  async function send(url: string, method: "POST" | "PATCH", body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(url, {
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
        method,
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        notes?: CallbackNote[];
      };
      if (!response.ok || !result.notes) {
        // Keep whatever was typed so nothing is lost.
        setError(result.error ?? "Couldn't save. Your text is still here, try again.");
        return false;
      }
      setNotes(result.notes);
      router.refresh();
      return true;
    } catch {
      setError("Couldn't save. Your text is still here, try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addNote() {
    const body = draft.trim();
    if (!body) return;
    if (await send(`/api/admin/callback-leads/${leadId}/notes`, "POST", { body })) setDraft("");
  }

  async function saveEdit(noteId: string) {
    if (
      await send(`/api/admin/callback-leads/${leadId}/notes/${noteId}`, "PATCH", {
        body: editText.trim(),
      })
    ) {
      setEditingId(null);
    }
  }

  function insertQuick(text: string) {
    setDraft((current) => (current.trim() ? `${current.trimEnd()} ${text}` : text));
  }

  return (
    <div className="mt-6">
      <span className={labelClass}>Notes</span>

      <div className="flex flex-wrap gap-2">
        {QUICK_NOTES.map(({ label, text }) => (
          <button
            className="rounded-full border border-[#E1E1EA] bg-[#F7F6FB] px-3 py-1.5 text-[13.5px] font-medium text-[#1c133b] hover:border-[#524096] disabled:opacity-50"
            disabled={busy}
            key={label}
            onClick={() => insertQuick(text)}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>

      <textarea
        aria-label="New note"
        className="mt-3 min-h-[88px] w-full rounded-xl border border-[#E1E1EA] bg-white px-3 py-2.5 text-[15px] text-[#1c133b] outline-none focus:border-[#524096]"
        disabled={busy}
        maxLength={CALLBACK_NOTE_MAX}
        onChange={(event) => setDraft(event.target.value)}
        placeholder="What was agreed? What's the next step, and when?"
        value={draft}
      />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          className="inline-flex h-11 items-center rounded-full bg-[#1c133b] px-5 text-[15px] font-semibold text-white disabled:opacity-50"
          disabled={busy || !draft.trim()}
          onClick={() => void addNote()}
          type="button"
        >
          {busy && draft.trim() ? "Adding…" : "Add note"}
        </button>
        {draft.length > CALLBACK_NOTE_MAX - 200 ? (
          <span className="text-[13px] text-[#5F5F66]">
            {CALLBACK_NOTE_MAX - draft.length} characters left
          </span>
        ) : null}
      </div>

      {error ? (
        <p className="mt-3 mb-0 text-[14px] font-medium text-[#C0272D]">{error}</p>
      ) : null}

      {notes.length ? (
        <ol className="mt-5 space-y-3">
          {notes.map((note) => {
            const canEdit =
              Boolean(viewerId) &&
              note.author_id === viewerId &&
              Date.now() - new Date(note.created_at).getTime() <= CALLBACK_NOTE_EDIT_WINDOW_MS;
            const editing = editingId === note.id;
            return (
              <li
                className={`rounded-xl border px-4 py-3 ${
                  note.pinned ? "border-[#524096]/40 bg-[#F3EEF8]" : "border-[#E1E1EA] bg-white"
                }`}
                key={note.id}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="m-0 text-[13px] text-[#5F5F66]">
                    {note.pinned ? (
                      <span className="mr-2 font-semibold uppercase tracking-[0.08em] text-[#524096]">
                        Summary
                      </span>
                    ) : null}
                    <span className="font-semibold text-[#1c133b]">{note.author_name ?? "An admin"}</span>
                    {" · "}
                    {when(note.created_at)}
                    {note.edited_at ? " · edited" : ""}
                  </p>
                  <div className="flex items-center gap-3 text-[13px] font-semibold">
                    {canEdit && !editing ? (
                      <button
                        className="text-[#524096] hover:underline disabled:opacity-50"
                        disabled={busy}
                        onClick={() => {
                          setEditingId(note.id);
                          setEditText(note.body);
                        }}
                        type="button"
                      >
                        Edit
                      </button>
                    ) : null}
                    <button
                      aria-pressed={note.pinned}
                      className="inline-flex items-center gap-1 text-[#524096] hover:underline disabled:opacity-50"
                      disabled={busy}
                      onClick={() =>
                        void send(`/api/admin/callback-leads/${leadId}/notes/${note.id}`, "PATCH", {
                          pinned: !note.pinned,
                        })
                      }
                      type="button"
                    >
                      <Pin aria-hidden className="h-3.5 w-3.5" strokeWidth={2.25} />
                      {note.pinned ? "Unpin" : "Pin as summary"}
                    </button>
                  </div>
                </div>
                {editing ? (
                  <div className="mt-2">
                    <textarea
                      aria-label="Edit note"
                      className="min-h-[72px] w-full rounded-xl border border-[#E1E1EA] bg-white px-3 py-2.5 text-[15px] text-[#1c133b] outline-none focus:border-[#524096]"
                      disabled={busy}
                      maxLength={CALLBACK_NOTE_MAX}
                      onChange={(event) => setEditText(event.target.value)}
                      value={editText}
                    />
                    <div className="mt-2 flex gap-3">
                      <button
                        className="inline-flex h-9 items-center rounded-full bg-[#1c133b] px-4 text-[14px] font-semibold text-white disabled:opacity-50"
                        disabled={busy || !editText.trim()}
                        onClick={() => void saveEdit(note.id)}
                        type="button"
                      >
                        Save
                      </button>
                      <button
                        className="text-[14px] font-semibold text-[#5F5F66]"
                        onClick={() => setEditingId(null)}
                        type="button"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1.5 mb-0 whitespace-pre-wrap break-words text-[15px] text-[#1c133b]">
                    {note.body}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="mt-4 mb-0 text-[14px] text-[#5F5F66]">No notes yet.</p>
      )}
    </div>
  );
}
