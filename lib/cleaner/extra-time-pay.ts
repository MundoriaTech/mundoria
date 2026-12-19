import { agreedExtraTimePayPence } from "@/lib/bookings/extra-time-totals";
import { cleanerHourlyPay } from "@/lib/payments/cleaner-pay";
import { createAdminClient } from "@/lib/supabase/admin";
import type { CleanerJob } from "@/types/cleaner";

type JobPay = Pick<CleanerJob,
  "id" | "cleaner_id" | "amount_cleaner" | "service_type" |
  "cleaner_hourly_rate_pence" | "cleaner_standard_rate_pence" | "booking_add_ons" | "booking_time_extensions"
>;

export type ExtraTimePay = {
  basePence: number;
  extraPence: number;
  fixed: boolean;
};

/** Extra-time payouts go to the lead cleaner. A fixed payment covers the whole visit. */
export async function loadCleanerExtraTimePay(cleanerId: string, jobs: JobPay[]) {
  const eligible = jobs.filter((job) =>
    job.cleaner_id === cleanerId && job.booking_time_extensions?.some(
      (row) => ["approved", "charged", "failed"].includes(row.status),
    ),
  );
  const result = new Map<string, ExtraTimePay>();
  if (!eligible.length) return result;

  const ids = eligible.map((job) => job.id);
  const admin = createAdminClient();
  const [overrides, items] = await Promise.all([
    admin.from("booking_cleaner_pay_overrides")
      .select("booking_id,pay_pence").eq("cleaner_id", cleanerId).in("booking_id", ids),
    admin.from("payout_items").select("booking_id,amount")
      .eq("cleaner_id", cleanerId).eq("kind", "extra_time").in("booking_id", ids),
  ]);
  if (overrides.error || items.error) return result;

  const fixed = new Map((overrides.data ?? []).map((row) => [row.booking_id, Number(row.pay_pence)]));
  const recorded = new Map<string, number>();
  for (const item of items.data ?? []) {
    recorded.set(item.booking_id, (recorded.get(item.booking_id) ?? 0) + Number(item.amount));
  }

  for (const job of eligible) {
    const fixedPence = fixed.get(job.id);
    const rate = cleanerHourlyPay({
      addOnIds: job.booking_add_ons?.map((item) => item.add_on_id),
      hourlyRatePence: job.cleaner_hourly_rate_pence,
      standardRatePence: job.cleaner_standard_rate_pence,
      serviceType: job.service_type,
    });
    result.set(job.id, {
      basePence: fixedPence ?? Number(job.amount_cleaner ?? 0),
      extraPence: fixedPence === undefined
        ? agreedExtraTimePayPence(job.booking_time_extensions ?? [], rate.total, recorded.get(job.id))
        : 0,
      fixed: fixedPence !== undefined,
    });
  }
  return result;
}
