"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { useFeedback } from "@/components/shared/feedback-provider";
import { GeoapifyMapView, type GeoapifyMapCircle, type GeoapifyMapMarker } from "@/components/shared/geoapify-map-view";
import { ClientPagination, usePagedItems } from "@/components/shared/pagination-controls";
import { ukDateTime } from "@/lib/admin/format";
import type {
  WorkforceBookingPoint,
  WorkforceCleaner,
  WorkforcePlaceCoverage,
  WorkforceReadiness,
} from "@/lib/admin/workforce";
import { CONTACT_OUTCOMES, WORKFORCE_GROUPS, type ContactOutcome } from "@/lib/admin/workforce-shared";
import { cn } from "@/lib/utils";

const COVERAGE_COLOUR = { Limited: "#d97706", None: "#dc2626", Strong: "#16a34a" } as const;
const GROUP_COLOUR: Record<string, string> = {
  "Application not submitted": "#94a3b8",
  "Approved and ready": "#16a34a",
  "Submitted, checks in progress": "#2563eb",
};

type Tone = "good" | "warn" | "bad" | "info" | "muted";

export function Pill({ children, tone = "muted" }: { children: React.ReactNode; tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium",
        tone === "good" && "bg-[#dcfce7] text-[#166534]",
        tone === "warn" && "bg-[#fef3c7] text-[#92400e]",
        tone === "bad" && "bg-[#fee2e2] text-[#991b1b]",
        tone === "info" && "bg-[#EAE7F5] text-[#524096]",
        tone === "muted" && "bg-[#f1f0f5] text-[#6f6a82]",
      )}
    >
      {children}
    </span>
  );
}

const COVERAGE_TONE: Record<WorkforcePlaceCoverage["coverage"], Tone> = { Limited: "warn", None: "bad", Strong: "good" };

/** A styled, paginated table. Rows render on the client so filters and paging stay instant. */
function DataTable<T>({
  empty = "Nothing here yet.",
  headers,
  items,
  minWidth = 720,
  pageSize = 10,
  renderRow,
  resetKey,
}: {
  empty?: string;
  headers: string[];
  items: T[];
  minWidth?: number;
  pageSize?: number;
  renderRow: (item: T, index: number) => React.ReactNode;
  resetKey?: string | number;
}) {
  const { page, pageItems, setPage, totalItems } = usePagedItems(items, pageSize, resetKey);
  return (
    <div className="min-w-0">
      <div className="max-w-full overflow-x-auto rounded-[1rem] border border-[#EDEAF5]" role="region" tabIndex={0}>
        <table className="w-full text-sm" style={{ minWidth }}>
          <thead className="bg-[#F7F6FB] text-left">
            <tr>
              {headers.map((header) => (
                <th
                  className="whitespace-nowrap px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#6f6a82]"
                  key={header}
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="[&>tr:nth-child(even)]:bg-[#FBFAFD] [&>tr]:border-t [&>tr]:border-[#EDEAF5] [&>tr]:align-top">
            {pageItems.map((item, index) => renderRow(item, (page - 1) * pageSize + index))}
            {!items.length ? (
              <tr>
                <td className="px-4 py-8 text-center text-[#6f6a82]" colSpan={headers.length}>
                  {empty}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <ClientPagination className="mt-3" onPageChange={setPage} page={page} pageSize={pageSize} totalItems={totalItems} />
    </div>
  );
}

const td = "px-4 py-3";

/** Map of approved cleaners, applicants and recent customer bookings around Birmingham. */
export function WorkforceMap({
  bookings,
  cleaners,
  places,
}: {
  bookings: WorkforceBookingPoint[];
  cleaners: WorkforceCleaner[];
  places: WorkforcePlaceCoverage[];
}) {
  const [layers, setLayers] = useState({ applicants: true, bookings: true, places: true, reach: false });
  const markers: GeoapifyMapMarker[] = [];
  const circles: GeoapifyMapCircle[] = [];
  for (const cleaner of cleaners) {
    const approved = cleaner.group === "Approved and ready";
    if (!approved && !layers.applicants) continue;
    for (const point of cleaner.points) {
      markers.push({
        color: GROUP_COLOUR[cleaner.group],
        id: `${cleaner.id}-${point.code}`,
        position: point,
        title: `${cleaner.name} · ${cleaner.group} · ${point.code}`,
      });
      if (approved && layers.reach && cleaner.radiusMiles) {
        circles.push({
          center: point,
          color: "#16a34a",
          id: `reach-${cleaner.id}-${point.code}`,
          radiusMeters: Math.min(cleaner.radiusMiles, 25) * 1609.344,
        });
      }
    }
  }
  if (layers.places) {
    for (const place of places) {
      markers.push({
        color: COVERAGE_COLOUR[place.coverage],
        id: `place-${place.name}`,
        label: place.name,
        position: place,
        title: `${place.name}: ${place.coverage} coverage (${place.approved.length} approved)`,
      });
    }
  }
  if (layers.bookings) {
    bookings.forEach((booking, index) =>
      markers.push({
        color: booking.waiting || booking.missed ? "#dc2626" : "#7c3aed",
        id: `booking-${index}`,
        position: booking,
        title: `Booking · ${booking.postcode}${booking.waiting ? " · waiting for a cleaner" : booking.missed ? " · never matched" : ""}`,
      }),
    );
  }

  const toggles: Array<[keyof typeof layers, string]> = [
    ["places", "Places"],
    ["reach", "Travel reach"],
    ["applicants", "Applicants"],
    ["bookings", "Bookings"],
  ];
  const legend: Array<[string, string]> = [
    ["#16a34a", "Approved cleaner"],
    ["#2563eb", "Awaiting checks"],
    ["#94a3b8", "Unfinished application"],
    ["#7c3aed", "Booking"],
    ["#dc2626", "Booking with no cleaner"],
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {toggles.map(([key, label]) => (
          <button
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium transition",
              layers[key] ? "border-[#524096] bg-[#524096] text-white" : "border-[#e8e0f4] bg-white text-[#5a5470] hover:bg-[#f3eef8]",
            )}
            key={key}
            onClick={() => setLayers((current) => ({ ...current, [key]: !current[key] }))}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>
      <GeoapifyMapView
        center={{ lat: 52.4862, lng: -1.8904 }}
        circles={circles}
        className="h-[460px] rounded-[1rem]"
        markers={markers}
        zoom={9}
      />
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#5a5470]">
        {legend.map(([colour, label]) => (
          <span className="flex items-center gap-1.5" key={label}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: colour }} />
            {label}
          </span>
        ))}
        <span className="text-[#8b8798]">Points sit at postcode-district centres, not home addresses.</span>
      </div>
    </div>
  );
}

export function CoverageTable({ places }: { places: WorkforcePlaceCoverage[] }) {
  const [filter, setFilter] = useState<"all" | WorkforcePlaceCoverage["coverage"]>("all");
  const sorted = useMemo(() => [...places].sort((a, b) => a.miles - b.miles), [places]);
  const visible = filter === "all" ? sorted : sorted.filter((p) => p.coverage === filter);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {(["all", "Strong", "Limited", "None"] as const).map((key) => (
          <button
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium",
              filter === key ? "border-[#524096] bg-[#524096] text-white" : "border-[#e8e0f4] bg-white text-[#5a5470] hover:bg-[#f3eef8]",
            )}
            key={key}
            onClick={() => setFilter(key)}
            type="button"
          >
            {key === "all" ? "All places" : `${key} cover`} ({key === "all" ? places.length : places.filter((p) => p.coverage === key).length})
          </button>
        ))}
      </div>
      <DataTable
        headers={["Place", "Distance", "Coverage", "Approved", "Awaiting checks", "Unfinished nearby", "Bookings (90 days)", "Recommendation"]}
        items={visible}
        minWidth={1050}
        renderRow={(place) => (
          <tr key={place.name}>
            <td className={cn(td, "min-w-[230px]")}>
              <p className="font-medium text-[#1c133b]">{place.name}</p>
              <p className="text-xs text-[#8b8798]">{place.districts.join(" ")}</p>
            </td>
            <td className={cn(td, "whitespace-nowrap")}>{place.miles} mi</td>
            <td className={td}>
              <Pill tone={COVERAGE_TONE[place.coverage]}>{place.coverage}</Pill>
            </td>
            <td className={td}>
              <p className="font-semibold text-[#1E1848]">{place.approved.length}</p>
              {place.approved.length ? (
                <p className="cursor-help text-xs text-[#8b8798] underline decoration-dotted" title={place.approved.join(", ")}>
                  who?
                </p>
              ) : null}
            </td>
            <td className={td}>{place.pipeline}</td>
            <td className={td}>{place.unfinishedNearby}</td>
            <td className={td}>
              {place.bookings}
              {place.waiting ? <p className="text-xs font-medium text-[#b91c1c]">{place.waiting} waiting</p> : null}
            </td>
            <td className={cn(td, "max-w-[280px]")}>{place.recommendation}</td>
          </tr>
        )}
        resetKey={filter}
      />
    </div>
  );
}

export function RecruitmentPriorityTable({ rows }: { rows: WorkforceReadiness["recruit"] }) {
  return (
    <DataTable
      empty="Every place within reach has strong cover."
      headers={["Priority", "Place", "Cover", "Why"]}
      items={rows}
      minWidth={520}
      pageSize={5}
      renderRow={(row, index) => (
        <tr key={row.name}>
          <td className={td}>
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#EAE7F5] text-xs font-semibold text-[#524096]">
              {index + 1}
            </span>
          </td>
          <td className={td}>
            <p className="font-medium text-[#1c133b]">{row.name}</p>
            <p className="text-xs text-[#8b8798]">{row.miles} mi from Birmingham</p>
          </td>
          <td className={td}>
            <Pill tone={COVERAGE_TONE[row.coverage]}>{row.coverage}</Pill>
          </td>
          <td className={cn(td, "text-xs text-[#5a5470]")}>{row.reason}</td>
        </tr>
      )}
    />
  );
}

const SERVICE_TONE: Record<WorkforceReadiness["services"][number]["status"], Tone> = {
  "At risk": "warn",
  "No cleaner": "bad",
  OK: "good",
  Thin: "muted",
};

export function ServiceRiskTable({ rows }: { rows: WorkforceReadiness["services"] }) {
  return (
    <DataTable
      headers={["Service", "Available cleaners", "Awaiting checks", "Bookings (90 days)", "Status"]}
      items={rows}
      minWidth={560}
      pageSize={6}
      renderRow={(row) => (
        <tr key={row.label}>
          <td className={cn(td, "font-medium text-[#1c133b]")}>{row.label}</td>
          <td className={td}>{row.approved}</td>
          <td className={td}>{row.pipeline}</td>
          <td className={td}>{row.bookings}</td>
          <td className={td}>
            <Pill tone={SERVICE_TONE[row.status]}>{row.status}</Pill>
          </td>
        </tr>
      )}
    />
  );
}

/** Applicants Operations should call, with a quick contact log. */
export function WorkforceFollowUp({ cleaners }: { cleaners: WorkforceCleaner[] }) {
  const [filter, setFilter] = useState<"all" | "close" | "never">("all");
  const visible = cleaners.filter((c) =>
    filter === "close" ? c.stepRank >= 8 : filter === "never" ? c.contacts.length === 0 : true,
  );
  const chips: Array<[typeof filter, string, number]> = [
    ["all", "All unfinished", cleaners.length],
    ["close", "Close to finishing", cleaners.filter((c) => c.stepRank >= 8).length],
    ["never", "Not contacted yet", cleaners.filter((c) => c.contacts.length === 0).length],
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {chips.map(([key, label, count]) => (
          <button
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-medium",
              filter === key ? "border-[#524096] bg-[#524096] text-white" : "border-[#e8e0f4] bg-white text-[#5a5470] hover:bg-[#f3eef8]",
            )}
            key={key}
            onClick={() => setFilter(key)}
            type="button"
          >
            {label} ({count})
          </button>
        ))}
      </div>
      <DataTable
        empty="No unfinished applications to follow up."
        headers={["Applicant", "Where they stopped", "Area", "Activity", "Suggested action", "Contact log"]}
        items={visible}
        minWidth={1150}
        renderRow={(cleaner) => (
          <tr key={cleaner.id}>
            <td className={td}>
              <Link className="font-medium text-[#1c133b] hover:underline" href={`/admin/cleaner/${cleaner.id}`}>
                {cleaner.name}
              </Link>
              <p className="break-all text-xs text-[#6f6a82]">
                <a className="hover:underline" href={`mailto:${cleaner.email}`}>
                  {cleaner.email}
                </a>
              </p>
              {cleaner.phone ? (
                <a className="text-xs font-medium text-[#524096] hover:underline" href={`tel:${cleaner.phone}`}>
                  {cleaner.phone}
                </a>
              ) : null}
            </td>
            <td className={td}>
              <p>{cleaner.furthestStep}</p>
              <div className="mt-1.5 h-1.5 w-28 rounded-full bg-[#EDEAF5]">
                <div className="h-1.5 rounded-full bg-[#524096]" style={{ width: `${Math.min(100, (cleaner.stepRank / 13) * 100)}%` }} />
              </div>
            </td>
            <td className={td}>
              {cleaner.areas.length ? cleaner.areas.join(", ") : <span className="text-[#8b8798]">Not given yet</span>}
              {cleaner.town ? <p className="text-xs text-[#8b8798]">{cleaner.town}</p> : null}
            </td>
            <td className={cn(td, "text-xs")}>
              <p>
                {cleaner.daysSinceSignup === 0
                  ? "Signed up today"
                  : `Signed up ${cleaner.daysSinceSignup} day${cleaner.daysSinceSignup === 1 ? "" : "s"} ago`}
              </p>
              <p className={cn(cleaner.inactive && "text-[#b45309]")}>
                {cleaner.lastLogin ? `Last login ${ukDateTime(cleaner.lastLogin)}` : "Never logged in"}
              </p>
              <p className="text-[#8b8798]">{cleaner.autoReminders} automatic reminders</p>
            </td>
            <td className={cn(td, "max-w-[220px]")}>{cleaner.recommendedAction}</td>
            <td className={td}>
              <ContactLog cleanerId={cleaner.id} contacts={cleaner.contacts} />
            </td>
          </tr>
        )}
        resetKey={filter}
      />
    </div>
  );
}

function ContactLog({ cleanerId, contacts }: { cleanerId: string; contacts: WorkforceCleaner["contacts"] }) {
  const router = useRouter();
  const { success } = useFeedback();
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<ContactOutcome>("reached");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showAll, setShowAll] = useState(false);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/cleaners/${cleanerId}/contact-log`, {
        body: JSON.stringify({ note: note.trim() || undefined, outcome }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(result.error ?? "Couldn't save the contact. Try again.");
        return;
      }
      setNote("");
      setOpen(false);
      success({ kind: "done", title: "Contact logged" });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const shown = showAll ? contacts : contacts.slice(0, 2);
  return (
    <div className="w-72 space-y-1.5">
      {shown.map((contact) => (
        <div className="rounded-lg bg-muted/50 px-2 py-1 text-xs" key={`${contact.at}-${contact.outcome}`}>
          <p>
            <span className="font-medium">{CONTACT_OUTCOMES[contact.outcome]}</span>
            <span className="text-muted-foreground"> · {ukDateTime(contact.at)} · {contact.by}</span>
          </p>
          {contact.note ? <p className="whitespace-pre-wrap">{contact.note}</p> : null}
        </div>
      ))}
      {contacts.length > 2 ? (
        <button className="text-xs text-primary hover:underline" onClick={() => setShowAll((value) => !value)} type="button">
          {showAll ? "Show fewer" : `Show all ${contacts.length}`}
        </button>
      ) : null}
      {open ? (
        <div className="space-y-1.5">
          <select
            className="w-full rounded-md border bg-background px-2 py-1 text-sm"
            onChange={(event) => setOutcome(event.target.value as ContactOutcome)}
            value={outcome}
          >
            {(Object.keys(CONTACT_OUTCOMES) as ContactOutcome[]).map((key) => (
              <option key={key} value={key}>
                {CONTACT_OUTCOMES[key]}
              </option>
            ))}
          </select>
          <textarea
            className="w-full rounded-md border bg-background px-2 py-1 text-sm"
            maxLength={2000}
            onChange={(event) => setNote(event.target.value)}
            placeholder="What was said (optional)"
            rows={2}
            value={note}
          />
          {error ? <p className="text-xs text-[#9a3412]">{error}</p> : null}
          <div className="flex gap-2">
            <button
              className="rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground disabled:opacity-60"
              disabled={busy}
              onClick={save}
              type="button"
            >
              {busy ? "Saving…" : "Save"}
            </button>
            <button className="text-xs text-muted-foreground hover:underline" onClick={() => setOpen(false)} type="button">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button className="text-xs font-medium text-primary hover:underline" onClick={() => setOpen(true)} type="button">
          + Log a call or message
        </button>
      )}
    </div>
  );
}

const yn = (value: boolean | null) =>
  value == null ? <span className="text-[#8b8798]">–</span> : value ? "Yes" : "No";

const GROUP_TONE: Record<string, Tone> = {
  "Application not submitted": "muted",
  "Approved and ready": "good",
  "Submitted, checks in progress": "info",
};

/** Every cleaner, filterable by the dimensions the brief asks for. */
export function WorkforceRegister({ cleaners }: { cleaners: WorkforceCleaner[] }) {
  const router = useRouter();
  const [filters, setFilters] = useState({
    availability: "all",
    experience: "all",
    group: "all",
    kit: "all",
    service: "all",
    town: "all",
    transport: "all",
  });
  const [search, setSearch] = useState("");
  const [showExcluded, setShowExcluded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const options = useMemo(() => {
    const uniq = (values: Array<string | null>) => Array.from(new Set(values.filter((v): v is string => Boolean(v)))).sort();
    return {
      experience: ["Under 1 year", "1–2 years", "3–5 years", "6+ years"],
      group: [...WORKFORCE_GROUPS],
      kit: ["Both", "Equipment only", "Products only", "Neither"],
      service: uniq(cleaners.flatMap((c) => c.services)),
      town: uniq(cleaners.flatMap((c) => (c.town ? c.town.split(", ") : []))),
      transport: uniq(cleaners.map((c) => c.transport)),
    };
  }, [cleaners]);

  const groupRank = (c: WorkforceCleaner) => WORKFORCE_GROUPS.indexOf(c.group);
  const visible = cleaners.filter(
    (c) =>
      (showExcluded || !c.excluded) &&
      (filters.group === "all" || c.group === filters.group) &&
      (filters.town === "all" || (c.town ?? "").split(", ").includes(filters.town)) &&
      (filters.transport === "all" || c.transport === filters.transport) &&
      (filters.kit === "all" || c.kit === filters.kit) &&
      (filters.experience === "all" || c.experienceLevel === filters.experience) &&
      (filters.service === "all" || c.services.includes(filters.service)) &&
      (filters.availability === "all" ||
        (filters.availability === "weekends" && c.weekends) ||
        (filters.availability === "evenings" && c.evenings) ||
        (filters.availability === "short" && c.shortNotice) ||
        (filters.availability === "regular" && c.regularWork) ||
        (filters.availability === "fulltime" && c.hoursType === "Full-time")) &&
      (!search.trim() || `${c.name} ${c.email} ${c.areas.join(" ")}`.toLowerCase().includes(search.trim().toLowerCase())),
  ).sort((a, b) => groupRank(a) - groupRank(b) || b.stepRank - a.stepRank || a.name.localeCompare(b.name));
  const resetKey = JSON.stringify({ filters, search, showExcluded });

  async function toggleExcluded(cleaner: WorkforceCleaner) {
    setBusyId(cleaner.id);
    try {
      await fetch(`/api/admin/cleaners/${cleaner.id}/report-exclusion`, {
        body: JSON.stringify({ exclude: !cleaner.excluded }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  const control = "h-9 max-w-[190px] rounded-full border border-[#e8e0f4] bg-white px-3 text-sm text-[#1c133b]";
  const select = (key: keyof typeof filters, label: string, values: string[], names?: Record<string, string>) => (
    <select
      aria-label={label}
      className={cn(control, filters[key] !== "all" && "border-[#524096] bg-[#EAE7F5]")}
      onChange={(e) => setFilters((current) => ({ ...current, [key]: e.target.value }))}
      value={filters[key]}
    >
      <option value="all">{label}</option>
      {values.map((value) => (
        <option key={value} value={value}>
          {names?.[value] ?? value}
        </option>
      ))}
    </select>
  );
  const active = Object.values(filters).some((v) => v !== "all") || search.trim();

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className={cn(control, "w-60 max-w-none")} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email, postcode" value={search} />
        {select("group", "All statuses", options.group)}
        {select("town", "All locations", options.town)}
        {select("transport", "Any transport", options.transport)}
        {select("kit", "Any equipment", options.kit)}
        {select("experience", "Any experience", options.experience)}
        {select("service", "Any service", options.service)}
        {select("availability", "Any availability", ["weekends", "evenings", "short", "regular", "fulltime"], {
          evenings: "Evenings",
          fulltime: "Full-time",
          regular: "Regular clients",
          short: "Short notice",
          weekends: "Weekends",
        })}
        {active ? (
          <button
            className="text-xs font-medium text-[#524096] hover:underline"
            onClick={() => {
              setFilters({ availability: "all", experience: "all", group: "all", kit: "all", service: "all", town: "all", transport: "all" });
              setSearch("");
            }}
            type="button"
          >
            Clear filters
          </button>
        ) : null}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-[#5a5470]">
          <input checked={showExcluded} onChange={(e) => setShowExcluded(e.target.checked)} type="checkbox" />
          Show test accounts
        </label>
      </div>
      <DataTable
        empty="No cleaners match these filters."
        headers={["Cleaner", "Status", "Location", "Travel", "Equipment", "Experience", "Services", "Hours", "Availability", "Outstanding", ""]}
        items={visible}
        minWidth={1650}
        pageSize={15}
        renderRow={(c) => (
          <tr className={cn(c.excluded && "opacity-60")} key={c.id}>
            <td className={td}>
              <Link className="font-medium text-[#1c133b] hover:underline" href={`/admin/cleaner/${c.id}`}>
                {c.name}
              </Link>
              <p className="break-all text-xs text-[#8b8798]">{c.email}</p>
              {c.inactive ? (
                <span className="mt-1 inline-block">
                  <Pill tone="warn">Inactive</Pill>
                </span>
              ) : null}
            </td>
            <td className={td}>
              <Pill tone={GROUP_TONE[c.group]}>{c.group}</Pill>
              <p className="mt-1 text-xs text-[#6f6a82]">{c.stage}</p>
              {c.group === "Application not submitted" ? <p className="text-xs text-[#8b8798]">{c.furthestStep}</p> : null}
            </td>
            <td className={td}>
              {c.areas.length ? c.areas.join(", ") : <span className="text-[#8b8798]">–</span>}
              {c.town ? <p className="text-xs text-[#8b8798]">{c.town}</p> : null}
              {c.milesFromBirmingham != null ? <p className="text-xs text-[#8b8798]">{c.milesFromBirmingham} mi from Birmingham</p> : null}
            </td>
            <td className={td}>
              {c.transport ?? <span className="text-[#8b8798]">–</span>}
              {c.radiusMiles != null ? <p className="text-xs text-[#8b8798]">up to {c.radiusMiles} mi</p> : null}
            </td>
            <td className={td}>
              {c.kit ?? <span className="text-[#8b8798]">–</span>}
              {c.canCarryKit ? <p className="text-xs text-[#8b8798]">Can carry kit: {c.canCarryKit}</p> : null}
              {c.equipmentTypes.length ? (
                <p className="text-xs text-[#8b8798]" title={c.equipmentTypes.join(", ")}>
                  {c.equipmentTypes.length} equipment type{c.equipmentTypes.length === 1 ? "" : "s"}
                </p>
              ) : null}
            </td>
            <td className={td}>
              {c.experienceLevel ?? <span className="text-[#8b8798]">–</span>}
              {c.priorWork ? <p className="text-xs text-[#8b8798]">{c.priorWork.replace("_", " ")}</p> : null}
              <div className="mt-1 flex flex-wrap gap-1">
                {c.needsTraining ? <Pill tone="warn">Needs training</Pill> : null}
                {c.specialistReady ? <Pill tone="good">Specialist-ready</Pill> : null}
              </div>
            </td>
            <td className={cn(td, "max-w-[220px] text-xs")} title={c.services.join(", ")}>
              {c.services.length ? (
                <>
                  <span className="font-medium text-[#1c133b]">{c.services.length} services</span>
                  <p className="line-clamp-2 text-[#8b8798]">{c.services.join(", ")}</p>
                </>
              ) : (
                <span className="text-[#8b8798]">–</span>
              )}
            </td>
            <td className={td}>
              {c.hoursBand ?? <span className="text-[#8b8798]">–</span>}
              {c.hoursType ? <p className="text-xs text-[#8b8798]">{c.hoursType}</p> : null}
            </td>
            <td className={cn(td, "text-xs")}>
              <p>{c.availabilityDays ?? "–"}</p>
              <p className="text-[#8b8798]">
                Weekends {yn(c.weekends)} · Evenings {yn(c.evenings)}
              </p>
              <p className="text-[#8b8798]">
                Short notice {yn(c.shortNotice)} · Regular {yn(c.regularWork)}
              </p>
            </td>
            <td className={cn(td, "max-w-[240px] text-xs")} title={c.outstanding.join("; ")}>
              {c.outstanding.length ? (
                <>
                  <span className="font-medium text-[#1c133b]">{c.outstanding.length} outstanding</span>
                  <p className="line-clamp-2 text-[#8b8798]">{c.outstanding.join("; ")}</p>
                </>
              ) : c.group === "Approved and ready" ? (
                c.recommendedAction
              ) : (
                "–"
              )}
            </td>
            <td className={td}>
              <button
                className="whitespace-nowrap text-xs font-medium text-[#524096] hover:underline disabled:opacity-60"
                disabled={busyId === c.id}
                onClick={() => toggleExcluded(c)}
                type="button"
              >
                {c.excluded ? "Count in report" : "Leave out (test)"}
              </button>
            </td>
          </tr>
        )}
        resetKey={resetKey}
      />
    </div>
  );
}

/**
 * Section jump links. The admin shell renders the page twice (mobile and
 * desktop layouts), so plain #anchors could land on the hidden copy: scroll
 * to whichever copy is visible instead.
 */
export function SectionNav({ items }: { items: ReadonlyArray<readonly [string, string]> }) {
  function go(id: string) {
    const target = Array.from(document.querySelectorAll<HTMLElement>(`[data-wf-section="${id}"]`)).find(
      (el) => el.offsetParent !== null,
    );
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  return (
    <nav className="flex flex-wrap gap-2">
      {items.map(([id, label], index) => (
        <button
          className="rounded-full border border-[#e8e0f4] bg-white px-3 py-1.5 text-xs font-medium text-[#5a5470] transition hover:border-[#524096] hover:text-[#524096]"
          key={id}
          onClick={() => go(id)}
          type="button"
        >
          {index + 1}. {label}
        </button>
      ))}
    </nav>
  );
}
