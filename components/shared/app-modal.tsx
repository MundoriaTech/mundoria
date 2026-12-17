"use client";

import { X } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";
import { useAutoDismiss } from "@/hooks/use-auto-dismiss";
import { useDialogFocus } from "@/hooks/use-dialog-focus";
import { useSwipeDismiss } from "@/hooks/use-swipe-dismiss";

export function AppModal({
  accent = "none",
  autoCloseMs = false,
  backdrop = "dim",
  children,
  className,
  closeClassName,
  closeDisabled = false,
  description,
  dismissOnOverlay = true,
  onClose,
  showClose = true,
  title,
}: {
  autoCloseMs?: number | false;
  accent?: "none" | "peach" | "destructive";
  /** `dim`, soft dark scrim. `blur`, page blur only, no overlay tint. */
  backdrop?: "dim" | "blur";
  children: ReactNode;
  className?: string;
  closeClassName?: string;
  closeDisabled?: boolean;
  description?: string;
  dismissOnOverlay?: boolean;
  onClose: () => void;
  showClose?: boolean;
  title: string;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const { interactions, fading } = useAutoDismiss(mounted ? autoCloseMs : false, onClose, closeDisabled);
  useDialogFocus(panelRef, mounted, onClose, closeDisabled);
  const swipe = useSwipeDismiss(panelRef, onClose, closeDisabled || !dismissOnOverlay);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  return createPortal(
    <div
      style={fading ? { opacity: 0, transition: "opacity 180ms ease-out" } : undefined}
      className={cn(
        "visible-viewport fixed z-[200] flex items-end justify-center p-0 sm:items-center sm:p-4",
        backdrop === "blur"
          ? "bg-[#1c133b]/20 backdrop-blur-md"
          : "bg-slate-950/45 backdrop-blur-[2px]",
      )}
    >
      <button
        aria-label="Close dialog"
        className="absolute inset-0 cursor-default"
        disabled={closeDisabled || !dismissOnOverlay}
        tabIndex={-1}
        onClick={() => {
          if (!closeDisabled && dismissOnOverlay) onClose();
        }}
        type="button"
      />
      <div
        aria-describedby={description ? descriptionId : undefined}
        aria-labelledby={titleId}
        aria-modal="true"
        role="dialog"
        className={cn(
          "relative z-10 flex max-h-[min(calc(var(--visible-height,100dvh)-1rem),40rem)] w-full min-w-0 max-w-md flex-col overflow-hidden rounded-t-2xl border border-border bg-card text-card-foreground shadow-xl outline-none sm:rounded-2xl",
          "pb-[env(safe-area-inset-bottom)] sm:pb-0",
          className,
        )}
        {...interactions}
        ref={panelRef}
        style={swipe.style}
        tabIndex={-1}
      >
        {dismissOnOverlay && showClose ? (
          <button aria-label="Drag down or activate to close" className="flex h-11 w-full shrink-0 touch-none items-center justify-center rounded-t-2xl sm:hidden" disabled={closeDisabled} type="button" {...swipe.handleProps}>
            <span aria-hidden className="h-1 w-10 rounded-full bg-muted-foreground/35" />
          </button>
        ) : null}
        {accent === "peach" ? (
          <div aria-hidden className="h-1 w-full shrink-0 bg-[#ffc79f]" />
        ) : null}
        {accent === "destructive" ? (
          <div aria-hidden className="h-1 w-full shrink-0 bg-destructive" />
        ) : null}

        <div className="min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6">
          {showClose ? (
            <button
              aria-label="Close"
              className={cn(
                "absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50",
                closeClassName,
              )}
              disabled={closeDisabled}
              onClick={onClose}
              type="button"
            >
              <X className="h-5 w-5" strokeWidth={2.5} />
            </button>
          ) : null}

          <h2
            className="pr-10 text-xl font-semibold tracking-tight text-foreground"
            id={titleId}
          >
            {title}
          </h2>
          {description ? (
            <p
              className="mt-2 text-sm leading-6 text-muted-foreground"
              id={descriptionId}
            >
              {description}
            </p>
          ) : null}
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
