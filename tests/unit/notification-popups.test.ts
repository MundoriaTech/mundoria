import assert from "node:assert/strict";
import test from "node:test";

import {
  bellItems,
  nextPopup,
  popupDuration,
} from "../../lib/ui/notification-popups";
import {
  clearNotificationCache,
  rememberPreview,
  shownPreviews,
} from "../../lib/ui/notification-cache";
import type { Notification } from "../../types/customer";

function notice(id: string, type = "booking_updated"): Notification {
  return {
    id,
    type,
    title: "Update",
    body: "Details",
    user_id: "customer",
    created_at: "2026-12-17T09:00:00Z",
    data: { booking_id: "visit" },
    is_read: false,
  };
}

test("booking previews expire independently of unread history and queued updates", () => {
  const items = bellItems([
    notice("a"),
    notice("b", "cleaner_changed"),
    notice("c", "message"),
  ]);
  const shown = new Set<string>();
  assert.equal(nextPopup(items, new Set(), shown)?.id, "a");
  shown.add("a");
  assert.equal(nextPopup(items, new Set(), shown)?.id, "b");
  shown.add("b");
  assert.equal(nextPopup(items, new Set(), shown), undefined);
  assert.equal(nextPopup(items, new Set(["c"]), shown)?.id, "c");
  assert.equal(items.filter((n) => !n.is_read).length, 3);
  assert.deepEqual(items.map(popupDuration), [8000, 8000, 5000]);
});

test("live critical alerts take priority and require explicit dismissal", () => {
  const items = bellItems([notice("a"), notice("urgent", "safety_alert")]);
  const urgent = nextPopup(items, new Set(["urgent"]), new Set());
  assert.equal(urgent?.id, "urgent");
  assert.equal(popupDuration(urgent!), false);
  assert.equal(
    popupDuration({ ...notice("b"), data: { requires_action: true } }),
    false,
  );
  assert.equal(popupDuration(notice("payment", "payment_failed")), false);
});

test("match one push copy per update without hiding distinct events or other bookings", () => {
  const rows = [
    notice("a"),
    notice("b"),
    notice("copy", "push"),
    { ...notice("other", "push"), data: { booking_id: "other" } },
    { ...notice("old", "push"), created_at: "2026-12-16T09:00:00Z" },
  ];
  const items = bellItems(rows);
  assert.deepEqual(
    items.map((item) => item.ids),
    [["a", "copy"], ["b"], ["other"], ["old"]],
  );
  assert.equal(
    nextPopup(
      bellItems([{ ...notice("a"), is_read: true }]),
      new Set(),
      new Set(),
    ),
    undefined,
  );
});

test("preview memory survives navigation without storage, isolates users and clears on logout", () => {
  rememberPreview("one", "update");
  assert.equal(shownPreviews("one").has("update"), true);
  assert.equal(shownPreviews("two").has("update"), false);
  clearNotificationCache();
  assert.equal(shownPreviews("one").has("update"), false);
});
