"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef } from "react";

export function BookingSelectionPrompt({
  title,
  description,
  secondaryLabel,
  primaryLabel,
  onDismiss,
  onPrimary,
}: {
  title: string;
  description: string;
  secondaryLabel: string;
  primaryLabel: string;
  onDismiss: () => void;
  onPrimary: () => void;
}) {
  const titleId = useId();
  const primary = useRef<HTMLButtonElement>(null);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;

  useEffect(() => {
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    primary.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") dismiss.current();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      trigger?.focus();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 px-0 pb-[calc(5.75rem+env(safe-area-inset-bottom))] sm:items-center sm:p-4 sm:pb-4">
      <div aria-hidden="true" className="absolute inset-0" onClick={onDismiss} />
      <div aria-labelledby={titleId} aria-modal="true"
        className="relative z-10 w-full max-w-md rounded-t-[1.75rem] bg-white px-5 pb-6 pt-8 shadow-[0_24px_60px_rgba(28,19,59,0.28)] sm:rounded-[1.75rem] sm:px-6"
        role="dialog">
        <button
          aria-label="Close"
          className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full text-[#1c133b] transition touch-manipulation hover:bg-[#f3f3f5]"
          onClick={onDismiss}
          type="button"
        >
          <X className="h-5 w-5" strokeWidth={2.5} />
        </button>
        <h3 className="pr-10 text-xl font-bold tracking-[-0.02em] text-[#1c133b]" id={titleId}>{title}</h3>
        <p className="mt-3 text-sm leading-6 text-[#5a5470]">{description}</p>
        <div className="mt-6 grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
          <button className="min-h-12 rounded-full border border-[#1c133b] bg-white px-4 py-3 text-sm font-semibold text-[#1c133b] touch-manipulation"
            onClick={onDismiss} type="button">{secondaryLabel}</button>
          <button className="min-h-12 rounded-full bg-[#1c133b] px-4 py-3 text-sm font-semibold text-white touch-manipulation"
            onClick={onPrimary} ref={primary} type="button">{primaryLabel}</button>
        </div>
      </div>
    </div>
  );
}
