import { formatMoney } from "@/lib/customer/services";
import { sendPushNotification } from "@/lib/notifications/send";
import type { createAdminClient } from "@/lib/supabase/admin";

export type CleanerRateScope = "visit" | "future";

type ChangedVisit = {
  id: string;
  from: number;
  to: number;
  scheduledDate: string;
};

type ChangedVisitForNotification = ChangedVisit & {
  cleanerId: string | null;
  allocatedCleaners: number;
};

export type CleanerRateResult = {
  updated: ChangedVisit[];
  skippedPaid: number;
  skippedFixed: number;
  ratePence: number;
  standard: boolean;
};

export async function setCleanerHourlyRate({
  admin,
  bookingId,
  ratePence,
  scope,
}: {
  admin: ReturnType<typeof createAdminClient>;
  bookingId: string;
  ratePence: number | null;
  scope: CleanerRateScope;
}): Promise<CleanerRateResult> {
  const { data, error } = await admin.rpc("set_booking_cleaner_base_rate", {
    target_id: bookingId,
    requested_rate: ratePence,
    include_future: scope === "future",
  });
  if (error) throw new Error(error.message);
  const { updated, ...result } = data as Omit<CleanerRateResult, "updated"> & {
    updated: ChangedVisitForNotification[];
  };
  await notifyCleaners(updated);
  return {
    ...result,
    updated: updated.map(({ id, from, to, scheduledDate }) => ({ id, from, to, scheduledDate })),
  };
}

async function notifyCleaners(visits: ChangedVisitForNotification[]) {
  const perCleaner = new Map<string, ChangedVisitForNotification[]>();
  for (const visit of visits) {
    if (!visit.cleanerId || visit.from === visit.to) continue;
    perCleaner.set(visit.cleanerId, [...(perCleaner.get(visit.cleanerId) ?? []), visit]);
  }
  await Promise.all(Array.from(perCleaner, async ([cleanerId, changes]) => {
    const first = changes[0];
    const body = changes.length === 1
      ? `Your pay for the visit on ${first.scheduledDate} is now ${formatMoney(Math.floor(first.to / first.allocatedCleaners))}.`
      : `Your pay has been updated for ${changes.length} visits, starting ${first.scheduledDate}.`;
    await sendPushNotification(cleanerId, "Job pay updated", body, {
      booking_id: first.id,
    }).catch(() => undefined);
  }));
}
