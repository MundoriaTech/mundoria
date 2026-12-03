"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export type ToastOptions = {
  title: string;
  note?: string;
  onUndo?: () => void | Promise<void>;
};
export function FeedbackToast({
  title,
  note,
  onUndo,
  onClose,
  onError,
}: ToastOptions & { onClose: () => void; onError: () => void }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const pending = useRef(false);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (paused || busy) return;
    const timer = window.setTimeout(
      () => closeRef.current(),
      onUndo ? 12000 : 6000,
    );
    return () => window.clearTimeout(timer);
  }, [paused, busy, onUndo]);
  return (
    <div
      className="flex min-w-0 items-center gap-3 rounded-2xl border border-[#e3deee] bg-white p-3 text-[#1c133b] shadow-xl"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setPaused(false);
      }}
    >
      <div className="min-w-0 flex-1" role="status">
        <p className="text-sm font-semibold">{title}</p>
        {note ? (
          <p className="mt-1 text-xs text-muted-foreground">{note}</p>
        ) : null}
      </div>
      {onUndo ? (
        <button
          type="button"
          disabled={busy}
          className="min-h-11 shrink-0 rounded-xl px-3 text-sm font-semibold text-primary hover:bg-muted"
          onClick={async () => {
            if (pending.current) return;
            pending.current = true;
            setBusy(true);
            try {
              await onUndo();
              onClose();
            } catch {
              pending.current = false;
              setBusy(false);
              onError();
            }
          }}
        >
          {busy ? "Restoring…" : "Undo"}
        </button>
      ) : null}
      <button
        type="button"
        aria-label="Dismiss notification"
        disabled={busy}
        onClick={onClose}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-muted"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
