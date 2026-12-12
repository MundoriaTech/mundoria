import { getCleanerJobs } from "@/lib/cleaner/server";
import { cleanerPayForOne } from "@/lib/payments/cleaner-pay";
import { getRequestUser } from "@/lib/supabase/request-client";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const jobs = await getCleanerJobs(user.id);
  return NextResponse.json({
    jobs: jobs.map((job) => {
      const address = Array.isArray(job.address) ? job.address[0] : job.address;
      const pay = cleanerPayForOne(job, { amountIsShare: true });
      return {
        address: {
          city: address?.city ?? null,
          postcode: address?.postcode ?? null,
        },
        amount_cleaner: job.amount_cleaner,
        // This cleaner's hours, rate (custom when an admin set one) and share.
        cleaner_custom_rate: pay.customRate,
        cleaner_paid_hours: pay.hours,
        cleaner_rate_pence: pay.ratePence,
        // getCleanerJobs already gives this cleaner's own share.
        cleaner_share_pence: job.amount_cleaner,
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
