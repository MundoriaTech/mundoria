"use client";

import { useEffect, useRef, type RefObject } from "react";

let lockCount = 0;
let originalOverflow = "";
const stack: HTMLElement[] = [];
const selector =
  'a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Trap the topmost dialog only, and restore focus without moving the page. */
export function useDialogFocus(
  ref: RefObject<HTMLElement>,
  open: boolean,
  onClose: () => void,
  disabled = false,
) {
  const closeRef = useRef(onClose);
  const disabledRef = useRef(disabled);
  closeRef.current = onClose;
  disabledRef.current = disabled;
  useEffect(() => {
    const panel = ref.current;
    if (!open || !panel) return;
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (!lockCount++) {
      originalOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    stack.push(panel);
    const items = () =>
      Array.from(panel.querySelectorAll<HTMLElement>(selector)).filter(
        (el) =>
          el.getClientRects().length &&
          getComputedStyle(el).visibility !== "hidden",
      );
    // Do not summon a phone keyboard just because a sheet opened.
    const autofocus = window.matchMedia("(pointer: fine)").matches
      ? panel.querySelector<HTMLElement>(
          "[data-autofocus], input:not([type=hidden]), textarea",
        )
      : null;
    (autofocus ?? panel).focus({ preventScroll: true });
    function key(event: KeyboardEvent) {
      // Let a combobox consume Escape before closing its containing dialog.
      if (event.defaultPrevented) return;
      if (stack[stack.length - 1] !== panel) return;
      if (event.key === "Escape" && !disabledRef.current) {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
      }
      if (event.key !== "Tab") return;
      const list = items();
      const first = list[0];
      const last = list[list.length - 1];
      if (!first) {
        event.preventDefault();
        panel?.focus();
        return;
      }
      if (
        event.shiftKey &&
        (document.activeElement === first ||
          document.activeElement === panel ||
          !panel?.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last ||
          !panel?.contains(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      const index = stack.lastIndexOf(panel);
      if (index >= 0) stack.splice(index, 1);
      if (--lockCount === 0) document.body.style.overflow = originalOverflow;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open, ref]);
}
