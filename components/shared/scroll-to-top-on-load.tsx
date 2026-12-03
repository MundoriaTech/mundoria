"use client";

import { useEffect } from "react";

/** Next handles forward links; the browser owns Back, reload and bfcache restoration. */
export function ScrollToTopOnLoad() {
  useEffect(() => {
    if ("scrollRestoration" in history) history.scrollRestoration = "auto";
  }, []);
  return null;
}
