import type { Notification } from "@/types/customer";

// Memory only. Cleared synchronously at logout, including when no bell is mounted.
export const notificationCache = new Map<
  string,
  { at: number; items: Notification[] }
>();
export function cachedNotifications(userId: string) {
  const entry = notificationCache.get(userId);
  return entry && Date.now() - entry.at < 300_000 ? entry.items : undefined;
}

// Only opaque IDs, scoped to the current account and browser tab. Showing a
// preview is independent of acknowledging a notification in the database.
export const POPUP_SESSION_KEY = "mundoria-notification-previews";
const previews = new Map<string, Set<string>>();

export function shownPreviews(userId: string) {
  const existing = previews.get(userId);
  if (existing) return existing;
  const ids = new Set<string>();
  try {
    const saved = JSON.parse(
      window.sessionStorage.getItem(POPUP_SESSION_KEY) ?? "null",
    );
    if (saved?.userId === userId && Array.isArray(saved.ids)) {
      for (const id of saved.ids) if (typeof id === "string") ids.add(id);
    }
  } catch {
    // Private browsers may block storage. Memory still covers navigation.
  }
  previews.set(userId, ids);
  return ids;
}

export function rememberPreview(userId: string, id: string) {
  const ids = shownPreviews(userId);
  ids.add(id);
  if (ids.size > 200) ids.delete(ids.values().next().value!);
  try {
    window.sessionStorage.setItem(
      POPUP_SESSION_KEY,
      JSON.stringify({ userId, ids: Array.from(ids) }),
    );
  } catch {
    // Fall back to the in-memory set.
  }
}

export function clearNotificationCache() {
  notificationCache.clear();
  previews.clear();
  try {
    window.sessionStorage.removeItem(POPUP_SESSION_KEY);
  } catch {
    // Storage blocked.
  }
}
