"use client";

import { useEffect } from "react";

declare global {
  interface Window {
    OneSignalDeferred?: Array<(OneSignal: OneSignalAPI) => void>;
  }
}

type OneSignalAPI = {
  init: (options: Record<string, unknown>) => Promise<void>;
  login?: (externalId: string) => Promise<void>;
  logout?: () => Promise<void>;
  Notifications?: {
    permissionNative?: string;
    requestPermission?: () => Promise<boolean>;
  };
  User?: {
    PushSubscription?: {
      id?: string | null;
      optIn?: () => Promise<void>;
    };
  };
};

/**
 * Loads OneSignal Web SDK v16 and stores the player/subscription id on the profile.
 * No-ops when NEXT_PUBLIC_ONESIGNAL_APP_ID is unset.
 */
export function OneSignalEnroll() {
  useEffect(() => {
    const appId =
      process.env.NEXT_PUBLIC_ONESIGNAL_APP_ID ??
      process.env.NEXT_PUBLIC_ONESIGNAL_APPID;
    if (!appId || typeof window === "undefined") return;

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal) => {
      try {
        await OneSignal.init({
          allowLocalhostAsSecureOrigin: true,
          appId,
          serviceWorkerParam: { scope: "/" },
        });
        await OneSignal.Notifications?.requestPermission?.();
        await OneSignal.User?.PushSubscription?.optIn?.();
        const playerId = OneSignal.User?.PushSubscription?.id ?? undefined;
        // The server returns the signed push id this browser signs in with,
        // so pushes reach every device the person uses.
        const response = await fetch("/api/profile/onesignal", {
          body: JSON.stringify(playerId ? { playerId } : {}),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        const { externalId } = (await response.json().catch(() => ({}))) as {
          externalId?: string | null;
        };
        if (externalId) await OneSignal.login?.(externalId);
      } catch {
        // Push enroll is best-effort, never block the shell.
      }
    });

    if (!document.getElementById("onesignal-sdk")) {
      const script = document.createElement("script");
      script.defer = true;
      script.id = "onesignal-sdk";
      script.src =
        "https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js";
      document.head.appendChild(script);
    }
  }, []);

  return null;
}

/** Stops this browser getting the signed-out person's pushes. */
export function oneSignalLogout() {
  if (typeof window === "undefined" || !window.OneSignalDeferred) return;
  window.OneSignalDeferred.push(async (OneSignal) => {
    try {
      await OneSignal.logout?.();
    } catch {
      // Best-effort.
    }
  });
}
