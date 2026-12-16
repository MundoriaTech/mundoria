"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import {
  ClientPagination,
  usePagedItems,
} from "@/components/shared/pagination-controls";
import { UserAvatar } from "@/components/shared/user-avatar";
import { SimpleSelect } from "@/components/ui/select";
import {
  cleanerFilterLabels,
  cleanerStatusFilter,
  groupCleaners,
  moreCleanerFilters,
  primaryCleanerFilters,
  type CleanerFilter,
} from "@/lib/admin/cleaner-filters";
import { onboardingCall } from "@/lib/admin/onboarding-calls";
import { ukDate } from "@/lib/admin/format";
import { PAGE_SIZES } from "@/lib/pagination";
import type { AdminCleaner } from "@/types/admin";

const GRID = "minmax(220px,1.6fr) 160px minmax(180px,1.4fr) 80px 120px 90px";

function CallTime({ cleaner }: { cleaner: AdminCleaner }) {
  const call = onboardingCall(cleaner.cleaner_profiles);
  if (!call) return null;
  return (
    <span className="mt-1 block text-xs font-medium text-[#524096]">
      Call · {call.label} · <time dateTime={call.startsAt}>{call.when}</time>
    </span>
  );
}

function digitsOnly(value: string) {
  return value.replace(/\D/g, "");
}

function AreasSummary({
  areas,
  className,
}: {
  areas: string[] | undefined;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const listId = useId();
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!areas?.length) return null;
  const shown = areas.slice(0, 4);
  const hidden = areas.slice(4);
  if (!hidden.length) {
    return <span className={className}>{shown.join(", ")}</span>;
  }

  return (
    <span className={className ? `relative ${className}` : "relative"} ref={rootRef}>
      {shown.join(", ")}{" "}
      <button
        aria-controls={listId}
        aria-expanded={open}
        className="inline whitespace-nowrap rounded-sm font-semibold text-[#524096] underline decoration-dotted underline-offset-2 hover:text-[#3D335F]"
        onClick={(event) => {
          // Row is a link — keep the click on "+N" from navigating away.
          event.preventDefault();
          event.stopPropagation();
          setOpen((current) => !current);
        }}
        type="button"
      >
        +{hidden.length}
      </button>
      {open ? (
        <span
          className="absolute left-0 top-[calc(100%+4px)] z-20 min-w-[12rem] max-w-[18rem] rounded-xl border border-[#e1e1ea] bg-white p-3 text-[13px] font-medium leading-5 text-[#3D335F] shadow-[0_12px_28px_rgba(28,19,59,0.16)]"
          id={listId}
          role="status"
        >
          {areas.join(", ")}
        </span>
      ) : null}
    </span>
  );
}

function matchesCleanerSearch(cleaner: AdminCleaner, areas: string[] | undefined, raw: string) {
  const query = raw.trim().toLowerCase();
  if (!query) return true;
  const haystack = [cleaner.full_name, cleaner.email, cleaner.phone ?? "", ...(areas ?? [])].join(" ").toLowerCase();
  if (haystack.includes(query)) return true;
  const queryDigits = digitsOnly(query);
  if (queryDigits.length >= 3) {
    if (digitsOnly(cleaner.phone ?? "").includes(queryDigits)) return true;
  }
  return false;
}

export function CleanersTable({
  cleaners,
  dormantIds,
  workingAreas,
}: {
  cleaners: AdminCleaner[];
  dormantIds: string[] | null;
  workingAreas: Record<string, string[]>;
}) {
  const [tab, setTab] = useState<CleanerFilter>("quiz_passed");
  const [search, setSearch] = useState("");
  const [area, setArea] = useState("");
  const dormant = useMemo(() => new Set(dormantIds ?? []), [dormantIds]);

  const groups = useMemo(() => {
    const prefix = area.trim().toUpperCase();
    const matches = cleaners.filter((cleaner) => {
      const areas = workingAreas[cleaner.id];
      return matchesCleanerSearch(cleaner, areas, search) &&
        (!prefix || areas?.some((value) => value.toUpperCase().startsWith(prefix)));
    });
    return groupCleaners(matches, dormant);
  }, [area, cleaners, dormant, search, workingAreas]);

  const more = moreCleanerFilters.find((value) => value === tab);
  const filtered = groups[tab];
  const dormantUnavailable = tab === "dormant" && dormantIds === null;
  const filterKey = `${tab}|${search}|${area}`;
  const { page, pageItems, setPage, totalItems } = usePagedItems(filtered, PAGE_SIZES.admin, filterKey);

  return (
    <div className="flex flex-col gap-4 rounded-[18px] bg-white p-3 sm:p-5">
      {/* Banner */}
      <div
        className="relative flex min-h-[70px] flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[14px] px-6"
        style={{ background: "linear-gradient(90deg,#7F71B1 0%,#6A5BA6 55%,#524096 100%)" }}
      >
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: "repeating-linear-gradient(115deg,rgba(255,255,255,0.07) 0 70px,rgba(255,255,255,0) 70px 140px)" }}
        />
        <div className="relative flex flex-col gap-0.5">
          <h2 className="m-0 text-[22.8px] font-semibold leading-none text-white" style={{ letterSpacing: "-0.01em" }}>
            {tab === "dormant" ? "Dormant applicants" : "Cleaners"}
          </h2>
          <span className="text-[15px] text-white" role="status">
            {dormantUnavailable ? "Count unavailable" : `${filtered.length} cleaner${filtered.length !== 1 ? "s" : ""}`}
          </span>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <label
          className="flex h-[46px] min-w-0 w-full sm:flex-1 sm:min-w-[220px] items-center gap-2.5 rounded-full bg-[#F3F4F6] px-4"
          style={{ boxSizing: "border-box" }}
        >
          <Search className="h-[18px] w-[18px] shrink-0 text-[#5F5F66] opacity-60" strokeWidth={2} />
          <input
            className="min-w-0 flex-1 border-none bg-transparent text-[15px] text-black outline-none placeholder:text-[#8A8A8A]"
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search cleaners"
            placeholder="Name, email, phone or area"
            value={search}
          />
        </label>

        <label
          className="flex h-[46px] w-full shrink-0 items-center rounded-full border-[1.5px] border-[#E1E1EA] bg-white px-[14px] sm:w-[180px]"
        >
          <input
            className="w-full border-none bg-transparent text-[14.5px] text-black outline-none placeholder:text-[#8A8A8A]"
            onChange={(e) => setArea(e.target.value)}
            aria-label="Working area"
            placeholder="Working area"
            value={area}
          />
        </label>
      </div>

      <div role="group" aria-label="Cleaner filters" className="flex flex-wrap items-center gap-2">
        {primaryCleanerFilters.map((value) => (
          <button
            aria-pressed={tab === value}
            className={`inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-sm font-semibold sm:gap-2 sm:px-3 transition-colors focus-visible:outline-offset-2 focus-visible:outline-[#524096] ${
              tab === value ? "bg-[#524096] text-white" : "bg-[#F3F4F6] text-[#524096] hover:bg-[#E7E7EF]"
            }`}
            key={value}
            onClick={() => setTab(value)}
            type="button"
          >
            {cleanerFilterLabels[value]}
            <span className={`rounded-full px-1.5 text-xs leading-5 tabular-nums ${tab === value ? "bg-white/20" : "bg-[#E7E7EF]"}`}>
              {groups[value].length}
            </span>
          </button>
        ))}
        <SimpleSelect
          aria-label="More cleaner filters"
          className={`w-auto max-w-full gap-1.5 rounded-full border-0 px-3 font-semibold shadow-none ${
            more ? "bg-[#524096] text-white" : "bg-[#F3F4F6] hover:bg-[#E7E7EF] data-[placeholder]:text-[#524096]"
          }`}
          onChange={(next) => {
            const selected = moreCleanerFilters.find((value) => value === next);
            if (selected) setTab(selected);
          }}
          options={moreCleanerFilters.map((value) => ({
            value,
            label: `${cleanerFilterLabels[value]} (${value === "dormant" && dormantIds === null ? "—" : groups[value].length})`,
          }))}
          placeholder="More"
          size="sm"
          value={more}
        />
      </div>

      {tab === "dormant" ? (
        <p className="px-1 text-sm text-muted-foreground" role={dormantIds === null ? "status" : undefined}>
          {dormantIds === null
            ? "Dormant status is temporarily unavailable. You can still find applicants under All."
            : "Inactive for at least 60 days, with no skills test pass or documents on file."}
        </p>
      ) : null}

      {/* Mobile cards */}
      <div className="flex flex-col gap-3 md:hidden">
        {pageItems.map((cleaner) => {
          const status = cleanerStatusFilter(cleaner, dormant);
          const areas = workingAreas[cleaner.id];
          return (
            <Link
              className="block rounded-[14px] bg-[#F3F4F6] p-4 transition hover:bg-[#ECEAF5]"
              href={`/admin/cleaners/${cleaner.id}`}
              key={cleaner.id}
            >
              <div className="flex items-start gap-3">
                <UserAvatar name={cleaner.full_name} preview={false} seed={cleaner.id} size="md" url={cleaner.avatar_url} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-semibold">{cleaner.full_name}</p>
                  </div>
                  <p className="mt-0.5 truncate text-[13.5px] text-[#5F5F66]">{cleaner.email}</p>
                  <CallTime cleaner={cleaner} />
                  {areas?.length ? (
                    <p className="mt-2 text-xs text-[#5F5F66]">
                      Areas: <AreasSummary areas={areas} />
                    </p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#5F5F66]">
                    <span>{status ? cleanerFilterLabels[status] : "—"}</span>
                    {cleaner.cleaner_profiles?.skills_exam_passed ? <span className="font-semibold text-emerald-800">Quiz passed</span> : null}
                    <span>{cleaner.cleaner_profiles?.total_jobs ?? 0} jobs</span>
                  </div>
                </div>
                <span className="shrink-0 text-[14px] font-semibold text-[#524096]">Review</span>
              </div>
            </Link>
          );
        })}
        {!filtered.length && !dormantUnavailable && (
          <div className="rounded-[14px] bg-[#F3F4F6] px-5 py-12 text-center">
            <p className="text-[17.4px] font-semibold">
              {cleaners.length ? "No cleaners match these filters." : "No cleaner accounts yet."}
            </p>
          </div>
        )}
      </div>

      {/* Desktop grid table */}
      <div className="hidden overflow-x-auto rounded-[18px] bg-[#F3F4F6] p-[6px] md:block">
        <div style={{ minWidth: "790px" }}>
          <div className="grid items-center gap-3 px-3 py-2.5" style={{ gridTemplateColumns: GRID }}>
            {["Name", "Phone", "Areas", "Jobs", "Status", "Applied"].map((col) => (
              <span className="text-[12.3px] font-semibold uppercase tracking-[0.1em] text-[#5F5F66]" key={col}>{col}</span>
            ))}
          </div>

          {pageItems.map((cleaner) => {
            const areas = workingAreas[cleaner.id];
            const status = cleanerStatusFilter(cleaner, dormant);
            return (
              <Link
                className="mb-[2px] grid cursor-pointer items-center gap-3 rounded-[12px] px-3 py-3 transition-colors hover:bg-white"
                href={`/admin/cleaners/${cleaner.id}`}
                key={cleaner.id}
                style={{ gridTemplateColumns: GRID }}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <UserAvatar
                    className="shrink-0"
                    name={cleaner.full_name}
                    preview={false}
                    seed={cleaner.id}
                    size="sm"
                    url={cleaner.avatar_url}
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold text-black">{cleaner.full_name}</span>
                    <span className="block truncate text-[12.3px] text-[#5F5F66]">{cleaner.email}</span>
                    <CallTime cleaner={cleaner} />
                  </span>
                </span>
                <span className="text-[15px] text-[#3D335F]">{cleaner.phone || "—"}</span>
                <span className="text-[14.5px] leading-snug text-[#5F5F66]">
                  {areas?.length ? (
                    <AreasSummary areas={areas} />
                  ) : (
                    <span className="text-[#9999A0]">—</span>
                  )}
                </span>
                <span className="text-[15px] text-[#3D335F]">{cleaner.cleaner_profiles?.total_jobs ?? 0}</span>
                <span className="text-[14.5px] text-[#3D335F]">
                  <span>{status ? cleanerFilterLabels[status] : "—"}</span>
                  {cleaner.cleaner_profiles?.skills_exam_passed ? (
                    <span className="mt-0.5 block text-xs font-medium text-emerald-800">Quiz passed</span>
                  ) : null}
                </span>
                <span className="text-[14.5px] text-[#5F5F66]">
                  {/* Application submitted; signup date until they submit. */}
                  {cleaner.cleaner_profiles?.info_accuracy_confirmed_at
                    ? ukDate(cleaner.cleaner_profiles.info_accuracy_confirmed_at)
                    : <span title="Signed up; application not submitted">{ukDate(cleaner.created_at)} (signed up)</span>}
                </span>
              </Link>
            );
          })}

          {!filtered.length && !dormantUnavailable && (
            <div className="px-5 py-12 text-center">
              <p className="text-[17.4px] font-semibold">
                {cleaners.length ? "No cleaners match these filters." : "No cleaner accounts yet."}
              </p>
            </div>
          )}
        </div>
      </div>

      <ClientPagination
        onPageChange={setPage}
        page={page}
        pageSize={PAGE_SIZES.admin}
        totalItems={totalItems}
      />
    </div>
  );
}
