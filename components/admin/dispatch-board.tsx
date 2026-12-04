"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import type { DispatchLane, DispatchVisit } from "@/lib/admin/dispatch-board";
import { bookingServiceName } from "@/lib/customer/services";
import { cn } from "@/lib/utils";
import type { BookingStatus } from "@/types/customer";

const START_HOUR = 7;
const END_HOUR = 21;
const HOUR_PX = 48;

const STATUS_PILL: Record<string, { bg: string; color: string; label: string }> = {
  awaiting_customer_confirmation: { bg: "#E0F4EB", color: "#1A7A4A", label: "Confirm" },
  awaiting_payment: { bg: "#FFF5E6", color: "#C17E24", label: "Awaiting pay" },
  cancelled: { bg: "#F0F0F0", color: "#6B6B70", label: "Cancelled" },
  cleaner_en_route: { bg: "#E8F0FF", color: "#2D5BE3", label: "En route" },
  completed: { bg: "#E0F4EB", color: "#1A7A4A", label: "Done" },
  confirmed: { bg: "#EAE7F5", color: "#524096", label: "Confirmed" },
  disputed: { bg: "#FEE9E9", color: "#C0272D", label: "Disputed" },
  in_progress: { bg: "#E0F4EB", color: "#1A7A4A", label: "Live" },
  matched: { bg: "#FFF5E6", color: "#C17E24", label: "Matched" },
  no_show: { bg: "#FEE9E9", color: "#C0272D", label: "No show" },
  pending_match: { bg: "#FFF5E6", color: "#C17E24", label: "Unassigned" },
};

function minutesFromMidnight(time: string) {
  const [h, m] = time.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

function blockStyle(visit: DispatchVisit) {
  const startMin = minutesFromMidnight(visit.scheduledStartTime);
  const durationMin = Math.max(30, visit.durationHours * 60);
  const top = ((startMin - START_HOUR * 60) / 60) * HOUR_PX;
  const height = (durationMin / 60) * HOUR_PX;
  return {
    height: `${Math.max(28, height)}px`,
    top: `${Math.max(0, top)}px`,
  };
}

function dateLabel(iso: string) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    weekday: "short",
  });
}

function VisitChip({ dense, visit }: { dense?: boolean; visit: DispatchVisit }) {
  const pill = STATUS_PILL[visit.status] ?? {
    bg: "#F3F4F6",
    color: "#5a5470",
    label: visit.status,
  };
  return (
    <Link
      className={cn(
        "block rounded-lg border border-[#EDEAF5] bg-white shadow-sm transition hover:border-[#524096]/40 hover:shadow",
        dense ? "px-2 py-1.5" : "px-2.5 py-2",
      )}
      href={`/admin/booking/${visit.id}`}
      style={{ borderLeftWidth: 3, borderLeftColor: pill.color }}
      title={`${visit.customerName ?? "Customer"} · ${visit.status}`}
    >
      <p className={cn("truncate font-semibold text-[#1E1848]", dense ? "text-[11px]" : "text-xs")}>
        {visit.scheduledStartTime}
        {dense ? "" : ` · ${bookingServiceName({ service_type: visit.serviceType })}`}
      </p>
      <p className={cn("truncate text-[#5a5470]", dense ? "text-[10px]" : "text-[11px]")}>
        {visit.customerName ?? "Customer"}
        {visit.area ? ` · ${visit.area}` : ""}
      </p>
      {!dense ? (
        <span
          className="mt-1 inline-flex rounded-full px-1.5 py-0.5 text-[10px] font-semibold"
          style={{ background: pill.bg, color: pill.color }}
        >
          {pill.label}
        </span>
      ) : null}
    </Link>
  );
}

function DayLane({ lane }: { lane: DispatchLane }) {
  const hours = END_HOUR - START_HOUR;
  const dayVisits = lane.visits;
  return (
    <div className="min-w-0 border-b border-[#EDEAF5] last:border-b-0">
      <div className="grid grid-cols-[9rem_3rem_minmax(0,1fr)]">
        <div className="sticky left-0 z-[1] border-r border-[#EDEAF5] bg-[#FAF9FC] px-3 py-3">
          <p className="truncate text-sm font-semibold text-[#1E1848]">{lane.cleanerName}</p>
          <p className="text-xs text-[#6f6a82]">
            {dayVisits.length} visit{dayVisits.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="relative border-r border-[#EDEAF5]/70 bg-[#FAF9FC]" style={{ height: hours * HOUR_PX }}>
          {Array.from({ length: hours }).map((_, index) => (
            <div
              className="absolute left-0 right-0 px-1 text-[10px] text-[#6f6a82]"
              key={index}
              style={{ top: index * HOUR_PX }}
            >
              {String(START_HOUR + index).padStart(2, "0")}
            </div>
          ))}
        </div>
        <div className="relative overflow-hidden" style={{ height: hours * HOUR_PX }}>
          {Array.from({ length: hours + 1 }).map((_, index) => (
            <div
              className="pointer-events-none absolute inset-x-0 border-t border-[#EDEAF5]/80"
              key={index}
              style={{ top: index * HOUR_PX }}
            />
          ))}
          {dayVisits.map((visit) => (
            <div
              className="absolute left-1 right-1 z-[1] sm:left-2 sm:right-2"
              key={visit.id}
              style={blockStyle(visit)}
            >
              <VisitChip visit={visit} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function WeekLane({
  days,
  lane,
}: {
  days: string[];
  lane: DispatchLane;
}) {
  return (
    <div className="min-w-0 border-b border-[#EDEAF5] last:border-b-0">
      <div
        className="grid"
        style={{ gridTemplateColumns: `9rem repeat(${days.length}, minmax(7rem, 1fr))` }}
      >
        <div className="sticky left-0 z-[1] border-r border-[#EDEAF5] bg-[#FAF9FC] px-3 py-3">
          <p className="truncate text-sm font-semibold text-[#1E1848]">{lane.cleanerName}</p>
          <p className="text-xs text-[#6f6a82]">
            {lane.visits.length} visit{lane.visits.length === 1 ? "" : "s"}
          </p>
        </div>
        {days.map((day) => {
          const dayVisits = lane.visits.filter((visit) => visit.scheduledDate === day);
          return (
            <div
              className="min-h-[7rem] space-y-1.5 border-l border-[#EDEAF5]/70 p-1.5"
              key={day}
            >
              {dayVisits.map((visit) => (
                <VisitChip dense key={visit.id} visit={visit} />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function DispatchBoard({
  days,
  lanes,
  view,
}: {
  days: string[];
  lanes: DispatchLane[];
  view: "day" | "week";
}) {
  const router = useRouter();

  if (!lanes.length) {
    return (
      <div className="rounded-[1.25rem] border border-[#EDEAF5] bg-white p-8 text-center shadow-[0_4px_12px_rgba(82,64,150,0.05)]">
        <p className="text-sm text-[#5a5470]">No visits in this window.</p>
        <Link
          className="mt-3 inline-block text-sm font-medium text-[#524096] hover:underline"
          href="/admin/matching?queue=needs_cleaner"
        >
          Open matching queue
        </Link>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-[1.25rem] border border-[#EDEAF5] bg-white shadow-[0_4px_12px_rgba(82,64,150,0.05)]">
      {view === "week" ? (
        <div className="overflow-x-auto">
          <div
            className="sticky top-0 z-[2] grid border-b border-[#EDEAF5] bg-[#FAF9FC] text-xs font-medium text-[#6f6a82]"
            style={{ gridTemplateColumns: `9rem repeat(${days.length}, minmax(7rem, 1fr))` }}
          >
            <div className="px-3 py-2">Cleaner</div>
            {days.map((day) => (
              <button
                className="border-l border-[#EDEAF5]/70 px-2 py-2 text-left hover:text-[#524096]"
                key={day}
                onClick={() =>
                  router.push(`/admin/dispatch?view=day&date=${day}`)
                }
                type="button"
              >
                {dateLabel(day)}
              </button>
            ))}
          </div>
          {lanes.map((lane) => (
            <WeekLane
              days={days}
              key={lane.cleanerId ?? "unassigned"}
              lane={lane}
            />
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <div className="grid grid-cols-[9rem_3rem_minmax(0,1fr)] border-b border-[#EDEAF5] bg-[#FAF9FC] text-xs font-medium text-[#6f6a82]">
            <div className="px-3 py-2">Cleaner</div>
            <div className="px-1 py-2">Time</div>
            <div className="px-3 py-2">Schedule</div>
          </div>
          {lanes.map((lane) => (
            <DayLane key={lane.cleanerId ?? "unassigned"} lane={lane} />
          ))}
        </div>
      )}
    </div>
  );
}

export function statusLabel(status: string) {
  return STATUS_PILL[status as BookingStatus]?.label ?? status;
}
