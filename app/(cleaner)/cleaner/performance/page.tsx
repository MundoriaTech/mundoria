import { redirect } from "next/navigation";

import { RatingDisputeList } from "@/components/cleaner/rating-dispute-list";
import { SectionHeading } from "@/components/customer/dashboard/section-banner";
import { getCleanerContext } from "@/lib/cleaner/server";
import { createServerClient } from "@/lib/supabase/server";
import type { PerformanceHistory } from "@/types/cleaner";

export const metadata = { title: "Performance" };

const tileLabel =
  "m-0 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#524096]/70";

export default async function CleanerPerformancePage() {
  const supabase = createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const [context, { data: history }, { data: heldRatings }] = await Promise.all([
    getCleanerContext(supabase, user.id),
    supabase
      .from("performance_history")
      .select("*")
      .eq("cleaner_id", user.id)
      .order("month"),
    supabase
      .from("ratings")
      .select("id,booking_id,mood,dispute_deadline")
      .eq("cleaner_id", user.id)
      .eq("application_status", "pending_hold")
      .order("dispute_deadline"),
  ]);
  const cleaner = context.cleanerProfile;
  if (!cleaner || !context.profile) redirect("/");
  const hasCompletedJobs = cleaner.total_jobs > 0;
  const cancellationReliability = Math.max(
    0,
    100 - cleaner.cancellation_count * 10,
  );
  const months = (history ?? []) as PerformanceHistory[];

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <RatingDisputeList ratings={heldRatings ?? []} />

      <section className="flex flex-col gap-4 rounded-[22px] bg-white p-4 sm:gap-5 sm:p-5">
        <SectionHeading title="Ratings and reliability" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Metric
            label="Customer rating"
            outOf={5}
            value={hasCompletedJobs ? cleaner.rating : null}
          />
          <Metric
            label="On-time arrival"
            value={hasCompletedJobs ? cleaner.on_time_rate : null}
          />
          <Metric
            label="Acceptance"
            value={
              hasCompletedJobs || Number(cleaner.acceptance_rate) !== 100
                ? cleaner.acceptance_rate
                : null
            }
          />
          <Metric
            label="Reliability · cancelling often means fewer new offers"
            value={hasCompletedJobs ? cancellationReliability : null}
          />
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-[22px] bg-white p-4 sm:p-5">
        <SectionHeading title="Monthly performance" />
        {months.length ? (
          <div className="rounded-[18px] bg-[#F3F4F6] px-4 pb-4 pt-6 sm:px-5">
            <div className="flex h-48 items-end gap-2.5 sm:gap-3">
              {months.map((item) => (
                <div
                  className="flex min-w-0 flex-1 flex-col items-center"
                  key={item.id}
                >
                  <div
                    className="w-full max-w-[2.5rem] rounded-t-[8px]"
                    style={{
                      background:
                        "linear-gradient(180deg, #6A5BA6 0%, #524096 100%)",
                      height: `${Math.max(4, item.total_score)}%`,
                    }}
                  />
                  <span className="mt-2 truncate text-[10px] font-medium text-[#8B8798]">
                    {item.month.slice(0, 7)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-[18px] bg-[#F3F4F6] px-5 py-12 text-center">
            <p className="m-0 text-[15px] font-semibold text-[#1E1848]">
              No monthly history yet
            </p>
            <p className="mx-auto mt-1.5 max-w-sm text-[13px] leading-5 text-[#6B6B70]">
              Monthly history appears after your first review cycle.
            </p>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-[22px] bg-white p-4 sm:p-5">
        <SectionHeading title="Reliability history" />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-[18px] bg-[#F3F4F6] p-4 sm:p-5">
            <p className={tileLabel}>Cancellations</p>
            <p className="m-0 mt-2 text-[28px] font-semibold leading-none tracking-[-0.03em] text-[#1E1848]">
              {cleaner.cancellation_count}
            </p>
          </div>
          <div className="rounded-[18px] bg-[#F3F4F6] p-4 sm:p-5">
            <p className={tileLabel}>No-shows</p>
            <p className="m-0 mt-2 text-[28px] font-semibold leading-none tracking-[-0.03em] text-[#1E1848]">
              {cleaner.no_show_count}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

function Metric({
  label,
  outOf = 100,
  value,
}: {
  label: string;
  outOf?: number;
  value: number | null;
}) {
  const width = value === null ? 0 : Math.min(100, (value / outOf) * 100);

  return (
    <div className="rounded-[18px] bg-[#F3F4F6] p-4 sm:p-5">
      <p className="m-0 text-[13px] leading-5 text-[#5F5F66]">{label}</p>
      <p className="m-0 mt-2 text-[22px] font-semibold tracking-[-0.02em] text-[#1E1848]">
        {value === null ? "Not enough data" : `${Number(value).toFixed(1)}${outOf === 100 ? "%" : " / 5"}`}
      </p>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-white">
        <div
          className="h-full rounded-full bg-[#524096]"
          style={{ width: `${width}%` }}
        />
      </div>
    </div>
  );
}
