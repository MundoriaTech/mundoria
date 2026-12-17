"use client";

import { useEffect, useRef, useState, type HTMLAttributes } from "react";

/** Count only time the user can see the message and isn't interacting with it. */
export function useAutoDismiss(
  duration: number | false,
  onClose: () => void,
  busy = false,
) {
  const close = useRef(onClose);
  close.current = onClose;
  const remaining = useRef(duration);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [touching, setTouching] = useState(false);
  const [fading, setFading] = useState(false);
  const paused = hover || focus || touching || busy;

  useEffect(() => {
    remaining.current = duration;
  }, [duration]);

  useEffect(() => {
    if (duration === false || paused) return;
    let started: number | undefined;
    let fade: number;
    let finish: number;
    function stop() {
      if (started === undefined) return;
      window.clearTimeout(fade);
      window.clearTimeout(finish);
      remaining.current = Math.max(
        0,
        Number(remaining.current) - (performance.now() - started),
      );
      started = undefined;
      setFading(false);
    }
    function sync() {
      if (document.hidden) return stop();
      if (started !== undefined) return;
      started = performance.now();
      const ms = Number(remaining.current);
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        fade = window.setTimeout(() => setFading(true), Math.max(0, ms - 180));
      }
      finish = window.setTimeout(() => close.current(), ms);
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      stop();
    };
  }, [duration, paused]);

  const interactions: HTMLAttributes<HTMLElement> =
    duration === false
      ? {}
      : {
          onPointerEnter: (event) => {
            if (event.pointerType === "mouse") setHover(true);
          },
          onPointerLeave: () => setHover(false),
          onTouchStart: () => setTouching(true),
          onTouchEnd: () => setTouching(false),
          onTouchCancel: () => setTouching(false),
          // An opened modal initially focuses its own container, before any interaction.
          onFocusCapture: (event) =>
            setFocus(event.target !== event.currentTarget),
          onBlurCapture: (event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setFocus(false);
          },
        };
  return { interactions, fading: fading && !paused };
}
