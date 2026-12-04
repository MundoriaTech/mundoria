"use client";

import { useRef, useState, type PointerEvent, type RefObject } from "react";

/** Drag the handle, leaving content scrolling and browser edge-back gestures alone. */
export function useSwipeDismiss(
  ref: RefObject<HTMLElement>,
  onDismiss: () => void,
  disabled = false,
) {
  const start = useRef<{ y: number; x: number } | null>(null);
  const suppressClick = useRef(false);
  const [distance, setDistance] = useState(0);
  const [dragging, setDragging] = useState(false);
  function reset() {
    start.current = null;
    setDragging(false);
    setDistance(0);
  }
  return {
    style: {
      transform: distance ? `translateY(${distance}px)` : undefined,
      transition: dragging ? "none" : "transform 180ms ease-out",
    },
    handleProps: {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        if (
          disabled ||
          event.button !== 0 ||
          event.clientX < 24 ||
          event.clientX > window.innerWidth - 24 ||
          !window.matchMedia("(max-width: 639px)").matches
        )
          return;
        suppressClick.current = false;
        start.current = { y: event.clientY, x: event.clientX };
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        if (!start.current) return;
        if (
          Math.abs(event.clientY - start.current.y) > 8 ||
          Math.abs(event.clientX - start.current.x) > 8
        )
          suppressClick.current = true;
        if (Math.abs(event.clientX - start.current.x) > 70) {
          reset();
          return;
        }
        setDistance(Math.max(0, event.clientY - start.current.y));
      },
      onPointerUp(event: PointerEvent<HTMLElement>) {
        const travelled = start.current ? event.clientY - start.current.y : 0;
        const threshold = Math.max(
          72,
          Math.min(140, (ref.current?.clientHeight ?? 400) * 0.25),
        );
        reset();
        if (travelled >= threshold && !disabled) onDismiss();
      },
      onClick() {
        if (!disabled && !suppressClick.current) onDismiss();
        suppressClick.current = false;
      },
      onPointerCancel: () => {
        suppressClick.current = true;
        reset();
      },
      onLostPointerCapture: reset,
    },
  };
}
