"use client";

import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";

/** Interruptible route fade. No route key: persistent layouts retain their state. */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!root.current || !root.current.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = root.current.animate([{ opacity: 0.7 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
    const interrupt = () => animation.cancel();
    window.addEventListener("pointerdown", interrupt, { once: true });
    window.addEventListener("keydown", interrupt, { once: true });
    return () => {
      animation.cancel();
      window.removeEventListener("pointerdown", interrupt);
      window.removeEventListener("keydown", interrupt);
    };
  }, [pathname]);
  return <div ref={root}>{children}</div>;
}
