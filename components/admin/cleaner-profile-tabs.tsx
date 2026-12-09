import Link from "next/link";

import { IncidentsTable, type IncidentRow } from "@/components/admin/incidents-table";
import { formatMoney } from "@/lib/customer/services";
import { ukDate, ukDateTime } from "@/lib/admin/format";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "earnings", label: "Earnings" },
  { id: "incidents", label: "Incidents" },
  { id: "messages", label: "Messages" },
] as const;

export type CleanerPayoutRow = {
  created_at: string;
  failure_reason?: string | null;
  id: string;
  net_amount: number;
  period_end: string;
  period_start: string;
  status: string;
};

export type CleanerEarningJob = {
  amount_cleaner: number | null;
  id: string;
  scheduled_date: string;
  service_type: string;
  status: string;
};

export function CleanerProfileTabs({
  active,
  cleanerId,
}: {
  active: (typeof TABS)[number]["id"];
  cleanerId: string;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {TABS.map((tab) => {
        const href =
          tab.id === "overview"
            ? `/admin/cleaners/${cleanerId}`
            : `/admin/cleaners/${cleanerId}?tab=${tab.id}`;
        const selected = active === tab.id;
        return (
          <Link
            className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
              selected
                ? "bg-[#524096] text-white"
                : "border border-[#EDEAF5] bg-white text-[#524096] hover:border-[#524096]"
            }`}
            href={href}
            key={tab.id}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}

export function CleanerEarningsPanel({
  jobs,
  payouts,
  statements,
}: {
  jobs: CleanerEarningJob[];
  payouts: CleanerPayoutRow[];
  statements: Array<{
    booking_id: string | null;
    doc_type: string;
    id: string;
    issued_at: string;
    number: string;
    total_pence: number;
  }>;
}) {
  const completed = jobs.filter((job) => job.status === "completed");
  const lifetime = completed.reduce(
    (sum, job) => sum + Number(job.amount_cleaner ?? 0),
    0,
  );
  const paid = payouts
    .filter((row) => row.status === "paid")
    .reduce((sum, row) => sum + Number(row.net_amount ?? 0), 0);

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Metric label="Lifetime cleaner earnings" value={formatMoney(lifetime)} />
        <Metric label="Paid out" value={formatMoney(paid)} />
        <Metric label="Completed jobs" value={String(completed.length)} />
      </div>

      <section className="rounded-xl border bg-card p-4 sm:p-5">
        <h2 className="font-semibold">Payouts</h2>
        {payouts.length ? (
          <ul className="mt-3 divide-y text-sm">
            {payouts.map((row) => (
              <li className="flex flex-wrap items-center justify-between gap-2 py-2.5" key={row.id}>
                <div>
                  <Link
                    className="font-medium text-[#524096] hover:underline"
                    href={`/admin/payouts/${row.id}`}
                  >
                    {ukDate(row.period_start)} – {ukDate(row.period_end)}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {row.status}
                    {row.failure_reason ? ` · ${row.failure_reason}` : ""}
                  </p>
                </div>
                <span className="font-semibold tabular-nums">
                  {formatMoney(Number(row.net_amount ?? 0))}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">No payouts yet.</p>
        )}
      </section>

      <section className="rounded-xl border bg-card p-4 sm:p-5">
        <h2 className="font-semibold">Settlement documents</h2>
        {statements.length ? (
          <ul className="mt-3 divide-y text-sm">
            {statements.map((row) => (
              <li className="flex flex-wrap justify-between gap-2 py-2.5" key={row.id}>
                <span>
                  {row.number} · {row.doc_type.replaceAll("_", " ")}
                  {row.booking_id ? (
                    <>
                      {" · "}
                      <Link
                        className="text-[#524096] hover:underline"
                        href={`/admin/booking/${row.booking_id}`}
                      >
                        Booking
                      </Link>
                    </>
                  ) : null}
                </span>
                <span className="tabular-nums">
                  {formatMoney(Number(row.total_pence ?? 0))} · {ukDateTime(row.issued_at)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">No statements yet.</p>
        )}
      </section>
    </div>
  );
}

export function CleanerIncidentsPanel({ rows }: { rows: IncidentRow[] }) {
  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">Incidents</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Safety and incident reports linked to this cleaner
      </p>
      <div className="mt-4">
        {rows.length ? (
          <IncidentsTable rows={rows} />
        ) : (
          <p className="text-sm text-muted-foreground">No incidents recorded.</p>
        )}
      </div>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#6f6a82]">
        {label}
      </p>
      <p className="mt-1 text-2xl font-semibold tracking-[-0.03em] text-[#1E1848]">
        {value}
      </p>
    </div>
  );
}
