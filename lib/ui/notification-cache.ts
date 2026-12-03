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
