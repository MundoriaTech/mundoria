"use client";

import { useEffect, useRef, type MouseEvent } from "react";
import { pointInTriangle } from "@/lib/ui/viewport";

/** Keep a submenu open while the pointer crosses its diagonal entrance. */
export function useSafeHover(onClose: () => void) {
  const cleanup = useRef<() => void>(() => {});
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => () => cleanup.current(), []);
  function cancel() {
    cleanup.current();
  }
  function leave(event: MouseEvent<HTMLElement>) {
    cancel();
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches)
      return;
    const menu =
      event.currentTarget.querySelector<HTMLElement>('[role="menu"]') ??
      event.currentTarget;
    const rect = menu.getBoundingClientRect();
    const origin = { x: event.clientX, y: event.clientY };
    const above = origin.y <= rect.top;
    const below = origin.y >= rect.bottom;
    const edge = above ? rect.top : below ? rect.bottom : null;
    const a =
      edge !== null
        ? { x: rect.left - 12, y: edge }
        : {
            x: origin.x < rect.left ? rect.left : rect.right,
            y: rect.top - 12,
          };
    const b =
      edge !== null
        ? { x: rect.right + 12, y: edge }
        : { x: a.x, y: rect.bottom + 12 };
    let timer = window.setTimeout(finish, 220);
    const deadline = window.setTimeout(finish, 900);
    function finish() {
      cancel();
      close.current();
    }
    function move(e: globalThis.MouseEvent) {
      const inside =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
      if (inside) {
        cancel();
        return;
      }
      if (pointInTriangle({ x: e.clientX, y: e.clientY }, origin, a, b)) {
        clearTimeout(timer);
        timer = window.setTimeout(finish, 220);
      }
    }
    document.addEventListener("mousemove", move);
    cleanup.current = () => {
      clearTimeout(timer);
      clearTimeout(deadline);
      document.removeEventListener("mousemove", move);
      cleanup.current = () => {};
    };
  }
  return { cancel, leave };
}
