"use client";

import { X } from "lucide-react";
import { useRef, useState } from "react";

import { useAutoDismiss } from "@/hooks/use-auto-dismiss";

export type ToastOptions = {
  title: string;
  note?: string;
  durationMs?: number | false;
  onAcknowledge?: () => void;
  onUndo?: () => void | Promise<void>;
};
export function FeedbackToast({
  title,
  note,
  onUndo,
  onAcknowledge,
  durationMs = onUndo ? 12000 : 5000,
  onClose,
  onError,
}: ToastOptions & { onClose: () => void; onError?: () => void }) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const { interactions, fading } = useAutoDismiss(durationMs, onClose, busy);
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      className="flex min-w-0 touch-pan-y items-center gap-2 rounded-2xl border border-[#e3deee] bg-white p-3 text-[#1c133b] shadow-xl"
      style={
        fading
          ? { opacity: 0, transition: "opacity 180ms ease-out" }
          : undefined
      }
      {...interactions}
      onTouchStart={(event) => {
        interactions.onTouchStart?.(event);
        const touch = event.touches[0];
        start.current =
          event.touches.length === 1
            ? { x: touch.clientX, y: touch.clientY }
            : null;
      }}
      onTouchEnd={(event) => {
        interactions.onTouchEnd?.(event);
        const from = start.current;
        start.current = null;
        if (!from || busy) return;
        const touch = event.changedTouches[0];
        const dx = Math.abs(touch.clientX - from.x);
        if (dx >= 60 && dx > Math.abs(touch.clientY - from.y) * 1.5) onClose();
      }}
    >
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]" role="status">
        <p className="text-sm font-semibold">{title}</p>
        {note ? (
          <p className="mt-1 max-h-[35dvh] overflow-y-auto text-sm leading-5 text-muted-foreground">
            {note}
          </p>
        ) : null}
      </div>
      {onAcknowledge ? (
        <button
          type="button"
          className="min-h-11 shrink-0 rounded-xl px-2 text-sm font-semibold text-primary hover:bg-muted"
          onClick={onAcknowledge}
        >
          Got it
        </button>
      ) : null}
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
              onError?.();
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
