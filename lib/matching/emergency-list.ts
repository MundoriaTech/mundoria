/**
 * Dynamic Emergency List, booking engine helpers.
 *
 * Rule: one primary holds the booking. Every other eligible cleaner stays
 * in reserve until unavailable or cleaning starts. List size ≠ push size , 
 * notify in rank order, three at a time.
 */

import { addMinutes } from "date-fns";

import {
  loadMatchingTravelBufferMinutes,
  scheduleClash,
} from "@/lib/matching/schedule-conflict";
import { filterCleanersForBooking } from "@/lib/matching/seed-accounts";
import { sendPushNotification } from "@/lib/notifications/send";
import { createAdminClient } from "@/lib/supabase/admin";

export type EmergencyListStatus =
  | "reserve"
  | "notified"
  | "promoted"
  | "removed"
  | "closed";

export type ConfirmationGate = "none" | "t24" | "t6" | "t1";

const CONFIRMATION_WINDOWS_MINUTES: Record<
  Exclude<ConfirmationGate, "none">,
  number
> = {
  t1: 20,
  t24: 120,
  t6: 45,
};

export function nextConfirmationGate(
  scheduledStart: Date,
  now: Date = new Date(),
): { dueAt: Date; gate: ConfirmationGate } | null {
  const msToStart = scheduledStart.getTime() - now.getTime();
  const hoursToStart = msToStart / (60 * 60 * 1000);

  if (hoursToStart <= 0) return null;
  if (hoursToStart <= 1.25 && hoursToStart > 0.15) {
    return {
      dueAt: addMinutes(now, CONFIRMATION_WINDOWS_MINUTES.t1),
      gate: "t1",
    };
  }
  // T−6 lands overnight for morning cleans (09:00 → ~03:00). A sleeping
  // cleaner would lose the job, so skip it in UK quiet hours; T−24 and T−1
  // still apply.
  if (hoursToStart <= 7 && hoursToStart > 5.5 && !isUkQuietHour(now)) {
    return {
      dueAt: addMinutes(now, CONFIRMATION_WINDOWS_MINUTES.t6),
      gate: "t6",
    };
  }
  if (hoursToStart <= 25 && hoursToStart > 23) {
    return {
      dueAt: addMinutes(now, CONFIRMATION_WINDOWS_MINUTES.t24),
      gate: "t24",
    };
  }
  return null;
}

const QUIET_START_HOUR_UK = 22;
const QUIET_END_HOUR_UK = 7;

function isUkQuietHour(date: Date) {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hourCycle: "h23",
      timeZone: "Europe/London",
    }).format(date),
  );
  return hour >= QUIET_START_HOUR_UK || hour < QUIET_END_HOUR_UK;
}

export async function formEmergencyList(
  bookingId: string,
  primaryCleanerId: string,
  rankedEligibleCleanerIds: string[],
) {
  const admin = createAdminClient();
  const reserves = rankedEligibleCleanerIds.filter((id) => id !== primaryCleanerId);
  const updatedAt = new Date().toISOString();

  await admin
    .from("booking_emergency_list")
    .delete()
    .eq("booking_id", bookingId)
    .neq("status", "promoted");

  await inChunks(reserves, 200, async (chunk, offset) => {
    await admin.from("booking_emergency_list").upsert(
      chunk.map((cleanerId, index) => ({
        booking_id: bookingId,
        cleaner_id: cleanerId,
        rank: offset + index + 1,
        status: "reserve" as const,
        updated_at: updatedAt,
      })),
      { onConflict: "booking_id,cleaner_id" },
    );
  });

  await admin
    .from("bookings")
    .update({ booking_protected: reserves.length > 0 })
    .eq("id", bookingId);

  await logDemandSignals(bookingId, primaryCleanerId, reserves);
  return { reserveCount: reserves.length };
}

async function logDemandSignals(
  bookingId: string,
  primaryCleanerId: string,
  reserveCleanerIds: string[],
) {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "service_type,scheduled_date,scheduled_start_time,amount_total,address:addresses(postcode)",
    )
    .eq("id", bookingId)
    .single();
  if (!booking) return;

  const address = Array.isArray(booking.address)
    ? booking.address[0]
    : booking.address;
  const postcodeArea =
    typeof address?.postcode === "string"
      ? address.postcode.split(/\s+/)[0]?.toUpperCase() ?? null
      : null;

  const rows = [
    {
      amount_total: booking.amount_total,
      booking_id: bookingId,
      cleaner_id: primaryCleanerId,
      postcode_area: postcodeArea,
      role: "primary",
      scheduled_date: booking.scheduled_date,
      scheduled_start_time: booking.scheduled_start_time,
      service_type: booking.service_type,
    },
    ...reserveCleanerIds.map((cleanerId) => ({
      amount_total: booking.amount_total,
      booking_id: bookingId,
      cleaner_id: cleanerId,
      postcode_area: postcodeArea,
      role: "reserve",
      scheduled_date: booking.scheduled_date,
      scheduled_start_time: booking.scheduled_start_time,
      service_type: booking.service_type,
    })),
  ];

  await inChunks(rows, 200, async (chunk) => {
    await admin.from("marketplace_demand_signals").insert(chunk);
  });
}

/** Every reserve, notified, and promoted cleaner, in rank order. */
export async function loadMatchingList(bookingId: string) {
  const admin = createAdminClient();
  const pageSize = 1000;
  const rows: { cleaner_id: string; rank: number; status: string }[] = [];

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await admin
      .from("booking_emergency_list")
      .select("cleaner_id,rank,status")
      .eq("booking_id", bookingId)
      .in("status", ["reserve", "notified", "promoted"])
      .order("rank")
      .range(from, from + pageSize - 1);
    if (error || !data?.length) break;
    rows.push(...data);
    if (data.length < pageSize) break;
  }

  return rows;
}

async function inChunks<T>(
  items: T[],
  size: number,
  run: (chunk: T[], offset: number) => Promise<void>,
) {
  for (let offset = 0; offset < items.length; offset += size) {
    await run(items.slice(offset, offset + size), offset);
  }
}

/** Drop reserves who accepted a clashing confirmed job. No reliability penalty. */
export async function pruneEmergencyListConflicts(bookingId: string) {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("scheduled_date,scheduled_start_time,estimated_duration_hours")
    .eq("id", bookingId)
    .single();
  if (!booking) return { removed: [] as string[] };

  const { data: reserves } = await admin
    .from("booking_emergency_list")
    .select("cleaner_id")
    .eq("booking_id", bookingId)
    .in("status", ["reserve", "notified"]);
  if (!reserves?.length) return { removed: [] as string[] };

  const bookingStart = new Date(
    `${booking.scheduled_date}T${booking.scheduled_start_time}`,
  );
  const bookingEnd = addMinutes(
    bookingStart,
    Number(booking.estimated_duration_hours ?? 2) * 60,
  );

  const cleanerIds = reserves.map((row) => row.cleaner_id);
  const [{ data: otherJobs }, travelBufferMinutes] = await Promise.all([
    admin
      .from("bookings")
      .select(
        "cleaner_id,scheduled_date,scheduled_start_time,estimated_duration_hours",
      )
      .eq("scheduled_date", booking.scheduled_date)
      .in("cleaner_id", cleanerIds)
      .in("status", [
        "confirmed",
        "awaiting_payment",
        "matched",
        "cleaner_en_route",
        "in_progress",
      ])
      .neq("id", bookingId),
    loadMatchingTravelBufferMinutes(admin),
  ]);

  const removed: string[] = [];
  for (const job of otherJobs ?? []) {
    if (!job.cleaner_id) continue;
    const start = new Date(
      `${job.scheduled_date}T${job.scheduled_start_time}`,
    );
    const end = addMinutes(
      start,
      Number(job.estimated_duration_hours ?? 2) * 60,
    );
    const clash = scheduleClash(
      { end: bookingEnd, start: bookingStart },
      { end, start },
      travelBufferMinutes,
    );
    if (!clash) continue;
    removed.push(job.cleaner_id);
    await admin
      .from("booking_emergency_list")
      .update({
        removed_reason:
          clash.kind === "buffer" ? "travel_buffer" : "schedule_conflict",
        status: "removed",
        updated_at: new Date().toISOString(),
      })
      .eq("booking_id", bookingId)
      .eq("cleaner_id", job.cleaner_id)
      .in("status", ["reserve", "notified"]);
  }

  if (removed.length) {
    const { count } = await admin
      .from("booking_emergency_list")
      .select("id", { count: "exact", head: true })
      .eq("booking_id", bookingId)
      .in("status", ["reserve", "notified"]);
    await admin
      .from("bookings")
      .update({ booking_protected: (count ?? 0) > 0 })
      .eq("id", bookingId);
  }

  return { removed };
}

export async function closeEmergencyList(bookingId: string) {
  const admin = createAdminClient();
  await admin
    .from("booking_emergency_list")
    .update({
      status: "closed",
      updated_at: new Date().toISOString(),
    })
    .eq("booking_id", bookingId)
    .in("status", ["reserve", "notified"]);
  await admin
    .from("bookings")
    .update({
      booking_protected: false,
      confirmation_due_at: null,
      confirmation_gate: "none",
    })
    .eq("id", bookingId);
}

/**
 * Promote next reserve(s) via ranked push, notify the top available wave
 * first (default wave size 3), first to accept becomes primary.
 */
export async function activateEmergencyList(
  bookingId: string,
  options: {
    excludeCleanerIds?: string[];
    waveSize?: number;
  } = {},
) {
  const admin = createAdminClient();
  await pruneEmergencyListConflicts(bookingId);

  const excluded = new Set(options.excludeCleanerIds ?? []);
  const waveSize = options.waveSize ?? 3;

  const { data: booking } = await admin
    .from("bookings")
    .select("id,customer_id,cleaner_id,service_type,status")
    .eq("id", bookingId)
    .single();
  if (!booking) return { notified: [] as string[], promoted: false };

  const { data: reserves } = await admin
    .from("booking_emergency_list")
    .select("cleaner_id,rank")
    .eq("booking_id", bookingId)
    .eq("status", "reserve")
    .order("rank", { ascending: true });

  const allowedReserves = new Set(
    await filterCleanersForBooking(
      admin,
      bookingId,
      (reserves ?? []).map((row) => row.cleaner_id as string),
    ),
  );
  const wave = (reserves ?? [])
    .filter(
      (row) => !excluded.has(row.cleaner_id) && allowedReserves.has(row.cleaner_id),
    )
    .slice(0, waveSize);

  if (!wave.length) {
    // Fall back to full rematch excluding previous primary.
    const { runMatchingEngine } = await import("@/lib/matching/engine");
    const previous = booking.cleaner_id ? [booking.cleaner_id] : [];
    await admin
      .from("bookings")
      .update({
        cleaner_id: null,
        status: "pending_match",
      })
      .eq("id", bookingId);
    const result = await runMatchingEngine(bookingId, {
      excludeCleanerIds: [...previous, ...Array.from(excluded)],
    });
    return { notified: [] as string[], promoted: result.matched };
  }

  await admin
    .from("bookings")
    .update({
      cleaner_id: null,
      status: "pending_match",
    })
    .eq("id", bookingId);

  const notified: string[] = [];
  for (const member of wave) {
    await admin.from("cleaner_job_responses").upsert(
      {
        booking_id: bookingId,
        cleaner_id: member.cleaner_id,
        expires_at: addMinutes(new Date(), 15).toISOString(),
        offered_at: new Date().toISOString(),
        responded_at: null,
        response: "expired",
      },
      { onConflict: "booking_id,cleaner_id" },
    );
    await admin
      .from("booking_emergency_list")
      .update({
        notified_at: new Date().toISOString(),
        status: "notified",
        updated_at: new Date().toISOString(),
      })
      .eq("booking_id", bookingId)
      .eq("cleaner_id", member.cleaner_id);

    await sendPushNotification(
      member.cleaner_id,
      "Urgent cleaning available",
      "A cleaning you showed interest in has become available.",
      { booking_id: bookingId, urgent: true },
    );
    await admin.from("matching_decisions").insert({
      booking_id: bookingId,
      cleaner_id: member.cleaner_id,
      decision: "emergency_list_offered",
      reasons: { rank: member.rank, wave: true },
    });
    notified.push(member.cleaner_id);
  }

  await sendPushNotification(
    booking.customer_id,
    "Your booking is protected",
    "We're arranging another Mundoria professional for your booking.",
    { booking_id: bookingId },
  );

  return { notified, promoted: false };
}

export async function markReservePromoted(
  bookingId: string,
  cleanerId: string,
) {
  const admin = createAdminClient();
  await admin
    .from("booking_emergency_list")
    .update({
      status: "promoted",
      updated_at: new Date().toISOString(),
    })
    .eq("booking_id", bookingId)
    .eq("cleaner_id", cleanerId);

  const { count } = await admin
    .from("booking_emergency_list")
    .select("id", { count: "exact", head: true })
    .eq("booking_id", bookingId)
    .in("status", ["reserve", "notified"]);

  await admin
    .from("bookings")
    .update({ booking_protected: (count ?? 0) > 0 })
    .eq("id", bookingId);

  await admin.from("matching_decisions").insert({
    booking_id: bookingId,
    cleaner_id: cleanerId,
    decision: "emergency_list_promoted",
    reasons: { source: "first_to_accept" },
  });
}

export async function notifyCustomerCleanerChanged(
  bookingId: string,
  previousCleanerName: string | null,
  newCleanerName: string | null,
) {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("customer_id")
    .eq("id", bookingId)
    .single();
  if (!booking) return;

  const previous = previousCleanerName?.split(" ")[0] ?? "Your cleaner";
  const next = newCleanerName?.split(" ")[0] ?? "another Mundoria professional";

  await sendPushNotification(
    booking.customer_id,
    "Your cleaning professional has changed",
    `${previous} is unable to attend, but we have already arranged ${next} for your booking.`,
    { booking_id: bookingId },
  );

  await admin.from("notifications").insert({
    body: `${previous} is unable to attend, but we have already arranged ${next} for your booking.`,
    data: { booking_id: bookingId },
    title: "Your cleaning professional has changed",
    type: "cleaner_changed",
    user_id: booking.customer_id,
  });
}
