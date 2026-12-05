"use client";

import { readConsent } from "@/lib/analytics/consent";

type Visibility = { visible?: (state: "show" | "hide") => void };

type SalesIqApi = {
  chatwindow?: Visibility & {
    minimize?: (handler?: () => void) => void;
  };
  floatbutton?: Visibility;
  floatwindow?: Visibility & {
    minimize?: (handler?: () => void) => void;
  };
  ready?: () => void;
  tracking?: { off?: () => void };
  visitor?: {
    chat?: {
      complete?: (handler: () => void) => void;
    };
  };
};

declare global {
  interface Window {
    $zoho?: {
      salesiq?: SalesIqApi;
    };
  }
}

const OPEN_ATTR = "data-salesiq-open";
/** Clears the mobile booking / location sticky CTA strip (book + quote). */
const STICKY_CLEARANCE = "calc(9rem + env(safe-area-inset-bottom, 0px))";
const FLOAT_SELECTOR = [
  ".zsiq_float",
  ".zsiq_floatmain",
  "#zsiq_float",
  "#zsiqwidget",
  "[class*='zsiq_float']",
  ".siq_bft",
  ".zsiq-newtheme",
].join(",");

const widgetSrc = process.env.NEXT_PUBLIC_ZOHO_SALESIQ_WIDGET_SRC;
let loading: Promise<void> | undefined;
let closeHooksBound = false;
let pageChromeBound = false;

function approvedScriptUrl() {
  if (!widgetSrc) return null;
  try {
    const url = new URL(widgetSrc);
    if (
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^salesiq\.(?:zoho|zohopublic)\.(?:com|eu)$/.test(url.hostname) &&
      url.pathname === "/widget" &&
      url.searchParams.get("wc")
    ) {
      return url.href;
    }
  } catch {
    // Invalid install URL: public pages stay without a launcher.
  }
  return null;
}

export function zohoSalesIqConfigured() {
  return Boolean(approvedScriptUrl());
}

function setSalesIqOpen(open: boolean) {
  if (typeof document === "undefined") return;
  if (open) document.documentElement.setAttribute(OPEN_ATTR, "");
  else document.documentElement.removeAttribute(OPEN_ATTR);
}

function floatNodes() {
  return Array.from(
    document.querySelectorAll<HTMLElement>(FLOAT_SELECTOR),
  );
}

function hideFloatDom(hide: boolean) {
  for (const node of floatNodes()) {
    if (hide) {
      node.style.setProperty("display", "none", "important");
      node.style.setProperty("visibility", "hidden", "important");
      node.style.setProperty("opacity", "0", "important");
      node.style.setProperty("pointer-events", "none", "important");
    } else {
      node.style.removeProperty("display");
      node.style.removeProperty("visibility");
      node.style.removeProperty("opacity");
      node.style.removeProperty("pointer-events");
    }
  }
}

function liftFloatDom(lift: boolean) {
  for (const node of floatNodes()) {
    if (lift) {
      node.style.setProperty("bottom", STICKY_CLEARANCE, "important");
    } else {
      node.style.removeProperty("bottom");
    }
  }
}

/**
 * Booking hides the launcher until Contact us opens chat; sticky bars lift it.
 * Re-run whenever SalesIQ injects nodes or page chrome attributes change.
 */
export function syncZohoSalesIqLauncher() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const booking = root.hasAttribute("data-booking-wizard");
  const open = root.hasAttribute(OPEN_ATTR);
  const sticky = root.hasAttribute("data-sticky-book");
  const widget = window.$zoho?.salesiq;

  try {
    if (booking && !open) {
      widget?.floatbutton?.visible?.("hide");
      hideFloatDom(true);
      return;
    }

    hideFloatDom(false);
    widget?.floatbutton?.visible?.("show");
    liftFloatDom(sticky || (booking && open));
  } catch {
    // Provider may still be booting.
  }
}

/** Keep the launcher in sync when SalesIQ mutates the DOM or booking chrome flips. */
export function bindZohoSalesIqPageChrome() {
  if (typeof document === "undefined" || pageChromeBound) return;
  pageChromeBound = true;

  const sync = () => syncZohoSalesIqLauncher();
  sync();

  const rootObserver = new MutationObserver(sync);
  rootObserver.observe(document.documentElement, {
    attributeFilter: ["data-booking-wizard", "data-sticky-book", OPEN_ATTR],
    attributes: true,
  });

  const bodyObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      const added = Array.from(mutation.addedNodes);
      for (let i = 0; i < added.length; i += 1) {
        const node = added[i];
        if (!(node instanceof HTMLElement)) continue;
        if (
          node.matches?.(FLOAT_SELECTOR) ||
          node.querySelector?.(FLOAT_SELECTOR)
        ) {
          sync();
          return;
        }
      }
    }
  });
  bodyObserver.observe(document.body, { childList: true, subtree: true });
}

function bindCloseHooks(widget: SalesIqApi) {
  if (closeHooksBound) return;
  closeHooksBound = true;
  const onClosed = () => {
    setSalesIqOpen(false);
    syncZohoSalesIqLauncher();
  };
  try {
    widget.floatwindow?.minimize?.(onClosed);
    widget.chatwindow?.minimize?.(onClosed);
    widget.visitor?.chat?.complete?.(onClosed);
  } catch {
    // Older widget builds omit some of these hooks.
  }
}

function loadWidget(src: string) {
  if (loading) return loading;
  if (document.getElementById("zsiqscript")) return Promise.resolve();

  loading = new Promise<void>((resolve) => {
    const script = document.createElement("script");
    const timeout = window.setTimeout(resolve, 3_500);
    window.$zoho ??= {};
    window.$zoho.salesiq ??= {};
    window.$zoho.salesiq.ready = () => {
      window.clearTimeout(timeout);
      try {
        const widget = window.$zoho?.salesiq;
        widget?.tracking?.off?.();
        if (widget) bindCloseHooks(widget);
        syncZohoSalesIqLauncher();
      } catch {
        // SalesIQ still owns the launcher once the script has loaded.
      }
      resolve();
    };
    script.id = "zsiqscript";
    script.src = src;
    script.async = true;
    script.onerror = () => {
      window.clearTimeout(timeout);
      script.remove();
      loading = undefined;
      resolve();
    };
    document.body.appendChild(script);
  });
  return loading;
}

export function closeZohoSupportChat() {
  const widget = window.$zoho?.salesiq;
  try {
    widget?.tracking?.off?.();
    widget?.floatbutton?.visible?.("hide");
    (widget?.chatwindow ?? widget?.floatwindow)?.visible?.("hide");
  } catch {
    // The provider may still be loading, or already closed.
  }
  setSalesIqOpen(false);
  syncZohoSalesIqLauncher();
}

/** Load SalesIQ after statistics consent and leave its own launcher visible. */
export async function mountZohoSupportChat() {
  const src = approvedScriptUrl();
  if (!src || !readConsent()?.analytics) return false;
  try {
    await loadWidget(src);
    if (!readConsent()?.analytics) {
      closeZohoSupportChat();
      return false;
    }
    const widget = window.$zoho?.salesiq;
    if (widget) bindCloseHooks(widget);
    widget?.tracking?.off?.();
    bindZohoSalesIqPageChrome();
    syncZohoSalesIqLauncher();
    return Boolean(widget?.floatbutton?.visible || widget?.chatwindow?.visible);
  } catch {
    return false;
  }
}

/**
 * Open the SalesIQ window (footer / booking “Contact us”).
 * During booking the launcher stays hidden until this opens the panel.
 */
export async function openZohoSupportChat() {
  const mounted = await mountZohoSupportChat();
  if (!mounted) return false;
  try {
    const widget = window.$zoho?.salesiq;
    const chat = widget?.chatwindow ?? widget?.floatwindow;
    if (!chat?.visible) return false;
    setSalesIqOpen(true);
    syncZohoSalesIqLauncher();
    chat.visible("show");
    // SalesIQ often repositions after open — lift again on the next frames.
    window.requestAnimationFrame(() => syncZohoSalesIqLauncher());
    window.setTimeout(() => syncZohoSalesIqLauncher(), 250);
    return true;
  } catch {
    setSalesIqOpen(false);
    syncZohoSalesIqLauncher();
    return false;
  }
}
