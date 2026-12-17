import type { Notification } from "@/types/customer";

const BOOKING_UPDATES = new Set(["booking_updated", "cleaner_changed"]);
const ACTION_REQUIRED = new Set([
  "safety_alert",
  "payment_failed",
  "job_offer",
  "extra_time_request",
  "cleaner_request_info",
]);

export function popupDuration(item: Notification): number | false {
  if (
    ACTION_REQUIRED.has(item.type) ||
    item.data?.requires_action === true ||
    (item.type === "time_proposal" && item.data?.proposal_id)
  )
    return false;
  return BOOKING_UPDATES.has(item.type) ? 8000 : 5000;
}

export type BellItem = Notification & { ids: string[] };

// Sending a push also saves a copy. Only merge identical, near-simultaneous
// copies of the same booking update, never two independent in-app events.
export function bellItems(rows: Notification[]): BellItem[] {
  const paired = new Set<string>();
  const messages = rows.filter((row) => BOOKING_UPDATES.has(row.type));
  const mirrors = new Map<string, Notification>();
  for (const push of rows) {
    if (push.type !== "push" || !push.data?.booking_id) continue;
    const match = messages.find(
      (row) =>
        !mirrors.has(row.id) &&
        row.user_id === push.user_id &&
        row.data?.booking_id === push.data.booking_id &&
        row.title === push.title &&
        row.body === push.body &&
        Math.abs(Date.parse(row.created_at) - Date.parse(push.created_at)) <=
          60000,
    );
    if (match) {
      paired.add(push.id);
      mirrors.set(match.id, push);
    }
  }
  return rows
    .filter((row) => !paired.has(row.id))
    .map((row) => {
      const mirror = mirrors.get(row.id);
      return {
        ...row,
        ids: mirror ? [row.id, mirror.id] : [row.id],
        is_read: mirror ? row.is_read && mirror.is_read : row.is_read,
      };
    });
}

// Don't replay a backlog of general notifications on login. Keep the previous
// behaviour of previewing recent booking changes and allow new live alerts.
export function nextPopup(
  items: BellItem[],
  live: ReadonlySet<string>,
  shown: ReadonlySet<string>,
) {
  const eligible = items.filter(
    (item, index) =>
      !item.is_read &&
      !shown.has(item.id) &&
      item.type !== "push" &&
      (live.has(item.id) || (index < 10 && BOOKING_UPDATES.has(item.type))),
  );
  return eligible.find((item) => popupDuration(item) === false) ?? eligible[0];
}
