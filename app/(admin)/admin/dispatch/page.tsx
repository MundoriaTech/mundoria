import Link from "next/link";

import { DispatchBoard } from "@/components/admin/dispatch-board";
import {
  daysInRange,
  loadDispatchBoard,
  londonWeekEnd,
  londonWeekStart,
} from "@/lib/admin/dispatch-board";
import { shiftLondonDate } from "@/lib/admin/dashboard-metrics";
import { londonDate } from "@/lib/finance-docs/settings";
import { SERVICES } from "@/lib/customer/services";

export const dynamic = "force-dynamic";

function hrefFor(params: Record<string, string | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const qs = search.toString();
  return qs ? `/admin/dispatch?${qs}` : "/admin/dispatch";
}

export default async function AdminDispatchPage({
  searchParams,
}: {
  searchParams: {
    date?: string;
    service?: string;
    status?: string;
    unassigned?: string;
    view?: string;
    zone?: string;
  };
}) {
  const today = londonDate();
  const view = searchParams.view === "day" ? "day" : "week";
  const anchor =
    searchParams.date && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date)
      ? searchParams.date
      : today;
  const from = view === "day" ? anchor : londonWeekStart(anchor);
  const to = view === "day" ? anchor : londonWeekEnd(anchor);
  const unassignedOnly = searchParams.unassigned === "1";

  const board = await loadDispatchBoard({
    from,
    service: searchParams.service,
    status: searchParams.status,
    to,
    unassignedOnly,
    zone: searchParams.zone,
  });
  const days = daysInRange(board.from, board.to);

  const prev =
    view === "day" ? shiftLondonDate(anchor, -1) : shiftLondonDate(from, -7);
  const next =
    view === "day" ? shiftLondonDate(anchor, 1) : shiftLondonDate(from, 7);

  const baseParams = {
    service: searchParams.service,
    status: searchParams.status,
    unassigned: unassignedOnly ? "1" : undefined,
    zone: searchParams.zone,
  };

  const rangeLabel =
    view === "day"
      ? new Date(`${from}T12:00:00Z`).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "long",
          timeZone: "UTC",
          weekday: "long",
          year: "numeric",
        })
      : `${new Date(`${from}T12:00:00Z`).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        })} – ${new Date(`${to}T12:00:00Z`).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
          year: "numeric",
        })}`;

  return (
    <div className="min-w-0 space-y-5">
      <p className="max-w-2xl text-sm leading-6 text-[#5a5470]">
        Day and week board of visits by cleaner. Unassigned work sits in its own
        lane — use{" "}
        <Link className="font-medium text-[#524096] hover:underline" href="/admin/matching">
          Matching
        </Link>{" "}
        to assign.
      </p>

      <div className="flex flex-col gap-3 rounded-[1.25rem] border border-[#EDEAF5] bg-white p-4 shadow-[0_4px_12px_rgba(82,64,150,0.05)] sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              className="inline-flex h-9 items-center rounded-md border border-input px-3 text-sm font-medium hover:bg-[#F7F5FB]"
              href={hrefFor({ ...baseParams, date: prev, view })}
            >
              ← Prev
            </Link>
            <Link
              className="inline-flex h-9 items-center rounded-md border border-input px-3 text-sm font-medium hover:bg-[#F7F5FB]"
              href={hrefFor({ ...baseParams, date: today, view })}
            >
              Today
            </Link>
            <Link
              className="inline-flex h-9 items-center rounded-md border border-input px-3 text-sm font-medium hover:bg-[#F7F5FB]"
              href={hrefFor({ ...baseParams, date: next, view })}
            >
              Next →
            </Link>
            <p className="ml-1 text-sm font-semibold text-[#1E1848]">{rangeLabel}</p>
          </div>
          <div className="flex rounded-md border border-input p-0.5 text-sm">
            <Link
              className={
                view === "day"
                  ? "rounded bg-[#524096] px-3 py-1.5 font-medium text-white"
                  : "rounded px-3 py-1.5 text-[#5a5470] hover:text-[#1E1848]"
              }
              href={hrefFor({ ...baseParams, date: anchor, view: "day" })}
            >
              Day
            </Link>
            <Link
              className={
                view === "week"
                  ? "rounded bg-[#524096] px-3 py-1.5 font-medium text-white"
                  : "rounded px-3 py-1.5 text-[#5a5470] hover:text-[#1E1848]"
              }
              href={hrefFor({ ...baseParams, date: anchor, view: "week" })}
            >
              Week
            </Link>
          </div>
        </div>

        <form className="flex flex-wrap gap-2" method="get">
          <input name="view" type="hidden" value={view} />
          <input name="date" type="hidden" value={anchor} />
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            defaultValue={searchParams.service ?? ""}
            name="service"
          >
            <option value="">All services</option>
            {SERVICES.map((service) => (
              <option key={service.value} value={service.value}>
                {service.label}
              </option>
            ))}
          </select>
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            defaultValue={searchParams.status ?? ""}
            name="status"
          >
            <option value="">All statuses</option>
            <option value="pending_match">Pending match</option>
            <option value="matched">Matched</option>
            <option value="confirmed">Confirmed</option>
            <option value="cleaner_en_route">En route</option>
            <option value="in_progress">In progress</option>
            <option value="completed">Completed</option>
          </select>
          <input
            className="h-9 w-28 rounded-md border border-input bg-background px-2 text-sm"
            defaultValue={searchParams.zone ?? ""}
            name="zone"
            placeholder="Zone e.g. SW"
          />
          <label className="inline-flex h-9 items-center gap-2 rounded-md border border-input px-2 text-sm">
            <input
              defaultChecked={unassignedOnly}
              name="unassigned"
              type="checkbox"
              value="1"
            />
            Unassigned only
          </label>
          <button
            className="h-9 rounded-md bg-[#524096] px-3 text-sm font-medium text-white"
            type="submit"
          >
            Apply
          </button>
        </form>

        <p className="text-xs text-[#6f6a82]">
          {board.totalVisits} visit{board.totalVisits === 1 ? "" : "s"}
          {board.unassignedCount
            ? ` · ${board.unassignedCount} unassigned`
            : ""}
        </p>
      </div>

      <DispatchBoard days={days} lanes={board.lanes} view={view} />
    </div>
  );
}
