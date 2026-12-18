"use client";

import { useEffect, useRef, useState } from "react";

const NAV_SCROLL_AT = 48;
/** Match Tailwind `lg`. */
const DESKTOP_MIN_WIDTH = "(min-width: 1024px)";

/** Keep the bar visible while a menu is open. Mobile is pinned by default. */
export function useLandingNavScrollHide(paused = false, { hideOnMobile = false } = {}) {
  const [hidden, setHidden] = useState(false);
  const lastScrollY = useRef(0);

  useEffect(() => {
    if (paused) {
      setHidden(false);
      return;
    }

    const media = window.matchMedia(DESKTOP_MIN_WIDTH);

    const reset = () => {
      setHidden(false);
      lastScrollY.current = window.scrollY;
    };

    const update = () => {
      if (!hideOnMobile && !media.matches) {
        reset();
        return;
      }

      const y = window.scrollY;
      const delta = y - lastScrollY.current;
      if (y < NAV_SCROLL_AT) {
        setHidden(false);
      } else if (delta > 6) {
        setHidden(true);
      } else if (delta < -6) {
        setHidden(false);
      }
      lastScrollY.current = y;
    };

    reset();
    window.addEventListener("scroll", update, { passive: true });
    media.addEventListener("change", update);
    return () => {
      window.removeEventListener("scroll", update);
      media.removeEventListener("change", update);
    };
  }, [paused, hideOnMobile]);

  return hidden;
}
