import { isSeedEmail } from "@/lib/matching/seed-accounts";
import type { createAdminClient } from "@/lib/supabase/admin";

const BOSOYE_CUSTOMER_IDS = new Set([
  "5af11b68-8ae3-4a5f-ab2f-2bc476e5a4ae",
  "d29df394-4763-4123-9624-83c15abb3e36",
  "e4bde565-afbc-4778-bd34-d1ba25590c37",
  "990308e0-9255-49b3-8247-f75d6fbd81ed",
]);

export const BOOKING_TEST_MARKED = "booking_test_marked";
export const BOOKING_TEST_REMOVED = "booking_test_removed";
export const BOOKING_TEST_ACTIONS = [BOOKING_TEST_MARKED, BOOKING_TEST_REMOVED];

export const BOOKING_CLASSIFICATION_LABELS = {
  staff: "Staff booking",
  test: "Test",
};

export type AdminBookingClassification = "customer" | keyof typeof BOOKING_CLASSIFICATION_LABELS;

export function adminBookingClassification(customerId: string | null, email?: string | null, testMarked = false): AdminBookingClassification {
  if (customerId && BOSOYE_CUSTOMER_IDS.has(customerId)) return "staff";
  if (testMarked || isSeedEmail(email)) return "test";
  return "customer";
}

/** Action rows arrive newest first. A removal supersedes the earlier mark. */
export function markedTestBookings(rows: { entity_id: string | null; action: string }[]) {
  const latestActions = new Map<string, boolean>();
  for (const { entity_id, action } of rows) {
    if (entity_id && !latestActions.has(entity_id)) {
      latestActions.set(entity_id, action === BOOKING_TEST_MARKED);
    }
  }
  return latestActions;
}

export function loadBookingTestMark(admin: ReturnType<typeof createAdminClient>, bookingId: string) {
  return admin
    .from("admin_action_logs")
    .select("action")
    .eq("entity_type", "booking")
    .eq("entity_id", bookingId)
    .eq("result", "success")
    .in("action", BOOKING_TEST_ACTIONS)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
}
