import { endOfMonth, startOfMonth, subMonths } from "date-fns";

import {
  isCleanerAttributedCancel,
  tallyFaultBreakdown,
} from "@/lib/scoring/fault";
import { createAdminClient } from "@/lib/supabase/admin";

export async function calculateCleanerScores(referenceDate = new Date()) {
  const admin = createAdminClient();
  const month = subMonths(referenceDate, 1);
  const from = startOfMonth(month);
  const to = endOfMonth(month);
  const { data: cleaners } = await admin
    .from("cleaner_profiles")
    .select("*")
    .in("status", ["certified", "active"]);
  const results: Record<string, unknown>[] = [];

  for (const cleaner of cleaners ?? []) {
    const [{ data: bookings }, { data: ratings }, { data: offers }, { data: lifetimeCancels }] =
      await Promise.all([
        admin
          .from("bookings")
          .select("*")
          .eq("cleaner_id", cleaner.id)
          .gte("scheduled_date", from.toISOString().slice(0, 10))
          .lte("scheduled_date", to.toISOString().slice(0, 10)),
        admin
          .from("ratings")
          .select("overall_score")
          .eq("cleaner_id", cleaner.id)
          .eq("application_status", "applied")
          .gte("created_at", from.toISOString())
          .lte("created_at", to.toISOString()),
        admin
          .from("cleaner_job_responses")
          .select("response,offered_at")
          .eq("cleaner_id", cleaner.id)
          .gte("offered_at", from.toISOString())
          .lte("offered_at", to.toISOString()),
        admin
          .from("bookings")
          .select("cancellation_type,cancellation_initiator,status")
          .eq("cleaner_id", cleaner.id)
          .eq("status", "cancelled"),
      ]);
    const periodBookings = bookings ?? [];
    const completed = periodBookings.filter(
      (booking) => booking.status === "completed",
    );
    const cancelled = periodBookings.filter(
      (booking) => booking.status === "cancelled",
    );
    const fault = tallyFaultBreakdown(cancelled);
    const cleanerFaultCancels = cancelled.filter((booking) =>
      isCleanerAttributedCancel({
        initiator: booking.cancellation_initiator as string | null,
        type: booking.cancellation_type as string | null,
      }),
    ).length;
    const averageRating = ratings?.length
      ? ratings.reduce(
          (sum, rating) => sum + Number(rating.overall_score),
          0,
        ) / ratings.length
      : Number(cleaner.rating ?? 0);
    const onTimeJobs = completed.filter((booking) => {
      if (!booking.actual_start_time) return false;
      const scheduled = new Date(
        `${booking.scheduled_date}T${booking.scheduled_start_time}`,
      );
      return (
        new Date(booking.actual_start_time).getTime() <=
        scheduled.getTime() + 10 * 60 * 1000
      );
    }).length;
    const accepted = (offers ?? []).filter(
      (offer) => offer.response === "accepted",
    ).length;
    const ratingScore = averageRating * 20;
    const onTimeScore = completed.length
      ? (onTimeJobs / completed.length) * 100
      : 100;
    const acceptanceScore = offers?.length
      ? (accepted / offers.length) * 100
      : 100;
    // ADM-10.01: only cleaner-attributed cancels hurt the cancellation score.
    const cancellationScore = periodBookings.length
      ? Math.max(0, (1 - cleanerFaultCancels / periodBookings.length) * 100)
      : 100;
    const totalScore =
      ratingScore * 0.5 +
      onTimeScore * 0.2 +
      acceptanceScore * 0.15 +
      cancellationScore * 0.15;
    const lifetimeFault = tallyFaultBreakdown(lifetimeCancels ?? []);
    const cleanerFaultCancelCount =
      lifetimeFault.cleaner + Number(cleaner.no_show_count ?? 0);

    await admin
      .from("cleaner_profiles")
      .update({
        acceptance_rate: acceptanceScore,
        cleaner_fault_cancel_count: cleanerFaultCancelCount,
        on_time_rate: onTimeScore,
        performance_score: totalScore,
      })
      .eq("id", cleaner.id);
    await admin.from("performance_history").upsert(
      {
        acceptance_score: acceptanceScore,
        cancellation_score: cancellationScore,
        cleaner_fault_cancels: fault.cleaner,
        cleaner_id: cleaner.id,
        customer_fault_cancels: fault.customer,
        jobs_completed: completed.length,
        month: from.toISOString().slice(0, 10),
        on_time_score: onTimeScore,
        platform_fault_cancels: fault.platform,
        rating_score: ratingScore,
        total_score: totalScore,
        unspecified_fault_cancels: fault.unspecified,
      },
      { onConflict: "cleaner_id,month" },
    );
    results.push({
      cleanerFaultCancels,
      cleanerId: cleaner.id,
      fault,
      totalScore,
    });
  }
  return results;
}
