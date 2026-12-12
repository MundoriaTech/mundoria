import { getCleanerJobs } from "@/lib/cleaner/server";
import { loadCleanerExtraTimePay } from "@/lib/cleaner/extra-time-pay";
import { cleanerPayForOne } from "@/lib/payments/cleaner-pay";
import { getRequestUser } from "@/lib/supabase/request-client";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const jobs = await getCleanerJobs(user.id);
  const extraTimePay = await loadCleanerExtraTimePay(user.id, jobs);
  return NextResponse.json({
    jobs: jobs.map((job) => {
      const address = Array.isArray(job.address) ? job.address[0] : job.address;
      const pay = cleanerPayForOne(job, { amountIsShare: true });
      const updatedPay = extraTimePay.get(job.id);
      return {
        address: {
          city: address?.city ?? null,
          postcode: address?.postcode ?? null,
        },
        amount_cleaner: job.amount_cleaner,
        // This cleaner's hours, rate (custom when an admin set one) and share.
        cleaner_custom_rate: pay.customRate,
        cleaner_paid_hours: pay.hours,
        cleaner_rate_pence: updatedPay?.extraPence || updatedPay?.fixed ? null : pay.ratePence,
        // getCleanerJobs already gives this cleaner's own share.
        cleaner_share_pence: updatedPay ? updatedPay.basePence + updatedPay.extraPence : job.amount_cleaner,
        cleaner_extra_time_pence: updatedPay?.extraPence ?? 0,
        id: job.id,
        is_recurring: job.is_recurring,
        scheduled_date: job.scheduled_date,
        scheduled_start_time: job.scheduled_start_time,
        service_type: job.service_type,
        status: job.status,
      };
    }),
  });
}
