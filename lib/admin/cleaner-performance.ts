import {
  emptyFaultBreakdown,
  isCleanerAttributedCancel,
  tallyFaultBreakdown,
  type FaultBreakdown,
} from "@/lib/scoring/fault";
import { createAdminClient } from "@/lib/supabase/admin";

export type CleanerPerformanceSnapshot = {
  acceptanceRate: number | null;
  cleanerFaultCancelCount: number;
  fault: FaultBreakdown;
  matchingReliability: number;
  noShowCount: number;
  onTimeRate: number | null;
  performanceScore: number | null;
  rating: number | null;
  recentMonth: {
    cancellationScore: number | null;
    cleanerFaultCancels: number | null;
    customerFaultCancels: number | null;
    jobsCompleted: number | null;
    month: string;
    platformFaultCancels: number | null;
    totalScore: number | null;
    unspecifiedFaultCancels: number | null;
  } | null;
  totalCancels: number;
  totalJobs: number;
};

/** Fault-attributed performance for the cleaner admin overview (ADM-10.01). */
export async function loadCleanerPerformance(
  cleanerId: string,
): Promise<CleanerPerformanceSnapshot> {
  const admin = createAdminClient();
  const [{ data: cleaner }, { data: cancels }, { data: history }] =
    await Promise.all([
      admin
        .from("cleaner_profiles")
        .select(
          "performance_score,rating,acceptance_rate,on_time_rate,cancellation_count,cleaner_fault_cancel_count,no_show_count,total_jobs",
        )
        .eq("id", cleanerId)
        .maybeSingle(),
      admin
        .from("bookings")
        .select("cancellation_type,cancellation_initiator,status")
        .eq("cleaner_id", cleanerId)
        .eq("status", "cancelled"),
      admin
        .from("performance_history")
        .select(
          "month,total_score,cancellation_score,jobs_completed,cleaner_fault_cancels,customer_fault_cancels,platform_fault_cancels,unspecified_fault_cancels",
        )
        .eq("cleaner_id", cleanerId)
        .order("month", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

  const fault = tallyFaultBreakdown(cancels ?? []);
  const noShowCount = Number(cleaner?.no_show_count ?? 0);
  const cleanerFaultCancelCount =
    cleaner?.cleaner_fault_cancel_count != null
      ? Number(cleaner.cleaner_fault_cancel_count)
      : fault.cleaner + noShowCount;
  const matchingReliability = Math.max(
    0,
    100 - cleanerFaultCancelCount * 10,
  );

  return {
    acceptanceRate:
      cleaner?.acceptance_rate != null ? Number(cleaner.acceptance_rate) : null,
    cleanerFaultCancelCount,
    fault: fault.cleaner || fault.customer || fault.platform || fault.unspecified
      ? fault
      : emptyFaultBreakdown(),
    matchingReliability,
    noShowCount,
    onTimeRate:
      cleaner?.on_time_rate != null ? Number(cleaner.on_time_rate) : null,
    performanceScore:
      cleaner?.performance_score != null
        ? Number(cleaner.performance_score)
        : null,
    rating: cleaner?.rating != null ? Number(cleaner.rating) : null,
    recentMonth: history
      ? {
          cancellationScore:
            history.cancellation_score != null
              ? Number(history.cancellation_score)
              : null,
          cleanerFaultCancels:
            history.cleaner_fault_cancels != null
              ? Number(history.cleaner_fault_cancels)
              : null,
          customerFaultCancels:
            history.customer_fault_cancels != null
              ? Number(history.customer_fault_cancels)
              : null,
          jobsCompleted:
            history.jobs_completed != null
              ? Number(history.jobs_completed)
              : null,
          month: history.month as string,
          platformFaultCancels:
            history.platform_fault_cancels != null
              ? Number(history.platform_fault_cancels)
              : null,
          totalScore:
            history.total_score != null ? Number(history.total_score) : null,
          unspecifiedFaultCancels:
            history.unspecified_fault_cancels != null
              ? Number(history.unspecified_fault_cancels)
              : null,
        }
      : null,
    totalCancels: (cancels ?? []).length,
    totalJobs: Number(cleaner?.total_jobs ?? 0),
  };
}

export function periodCleanerFaultRate(input: {
  bookings: Array<{
    cancellation_initiator?: string | null;
    cancellation_type?: string | null;
    status: string;
  }>;
}) {
  if (!input.bookings.length) return 0;
  const cleanerFault = input.bookings.filter(
    (booking) =>
      booking.status === "cancelled" &&
      isCleanerAttributedCancel({
        initiator: booking.cancellation_initiator,
        type: booking.cancellation_type,
      }),
  ).length;
  return cleanerFault / input.bookings.length;
}
