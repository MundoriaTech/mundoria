"use client";

import { useEffect } from "react";
import { hasSoftKeyboard } from "@/lib/ui/viewport";

/** One observer for all overlays; avoids each screen guessing keyboard height. */
export function ViewportObserver() {
  useEffect(() => {
    const root = document.documentElement;
    const viewport = window.visualViewport;
    let frame = 0;
    function sync() {
      frame = 0;
      const height = viewport?.height ?? window.innerHeight;
      const top = viewport?.offsetTop ?? 0;
      const active = document.activeElement;
      const editing =
        active instanceof HTMLElement &&
        (active.matches(
          "input:not([type=checkbox]):not([type=radio]):not([type=button]):not([readonly]), textarea:not([readonly])",
        ) ||
          active.isContentEditable ||
          active.tagName === "IFRAME");
      root.style.setProperty("--visible-height", `${height}px`);
      root.style.setProperty("--visible-top", `${top}px`);
      root.style.setProperty(
        "--visible-left",
        `${viewport?.offsetLeft ?? 0}px`,
      );
      root.style.setProperty(
        "--visible-width",
        `${viewport?.width ?? window.innerWidth}px`,
      );
      root.toggleAttribute(
        "data-soft-keyboard",
        hasSoftKeyboard(
          root.clientHeight,
          height,
          viewport?.scale ?? 1,
          editing,
        ),
      );
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(sync);
    }
    sync();
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      root.removeAttribute("data-soft-keyboard");
      for (const name of ["height", "top", "left", "width"])
        root.style.removeProperty(`--visible-${name}`);
    };
  }, []);
  return null;
}
