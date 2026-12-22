"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { useFeedback } from "@/components/shared/feedback-provider";
import { GeoapifyMapView, type GeoapifyMapCircle, type GeoapifyMapMarker } from "@/components/shared/geoapify-map-view";
import { ukDateTime } from "@/lib/admin/format";
import type { WorkforceCleaner, WorkforcePlaceCoverage } from "@/lib/admin/workforce";
import { CONTACT_OUTCOMES, WORKFORCE_GROUPS, type ContactOutcome } from "@/lib/admin/workforce-shared";
import { cn } from "@/lib/utils";

const COVERAGE_COLOUR = { Limited: "#d97706", None: "#dc2626", Strong: "#16a34a" } as const;
const GROUP_COLOUR: Record<string, string> = {
  "Application not submitted": "#94a3b8",
  "Approved and ready": "#16a34a",
  "Submitted, checks in progress": "#2563eb",
};

function Pill({ children, tone }: { children: React.ReactNode; tone?: "good" | "warn" | "bad" | "muted" }) {
  return (
    <span
      className={cn(
        "inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium",
        tone === "good" && "bg-[#dcfce7] text-[#166534]",
        tone === "warn" && "bg-[#fef3c7] text-[#92400e]",
        tone === "bad" && "bg-[#fee2e2] text-[#991b1b]",
        (!tone || tone === "muted") && "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

/** Map of approved cleaners, applicants and recent customer bookings around Birmingham. */
export function WorkforceMap({
  bookings,
  cleaners,
  places,
}: {
  bookings: Array<{ lat: number; lng: number; postcode: string; upcoming: boolean; waiting: boolean }>;
  cleaners: WorkforceCleaner[];
  places: WorkforcePlaceCoverage[];
}) {
  const [layers, setLayers] = useState({ applicants: true, bookings: true, places: true, reach: true });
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
        color: booking.waiting ? "#dc2626" : "#7c3aed",
        id: `booking-${index}`,
        position: booking,
        title: `Booking · ${booking.postcode}${booking.waiting ? " · waiting for a cleaner" : ""}`,
      }),
    );
  }

  const toggles: Array<[keyof typeof layers, string]> = [
    ["places", "Places (coverage colour)"],
    ["reach", "Approved cleaners’ travel reach"],
    ["applicants", "Applicants"],
    ["bookings", "Customer bookings (last 90 days)"],
  ];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-3 text-sm">
        {toggles.map(([key, label]) => (
          <label className="flex items-center gap-1.5" key={key}>
            <input
              checked={layers[key]}
              onChange={(event) => setLayers((current) => ({ ...current, [key]: event.target.checked }))}
              type="checkbox"
            />
            {label}
          </label>
        ))}
      </div>
      <GeoapifyMapView
        center={{ lat: 52.4862, lng: -1.8904 }}
        circles={circles}
        className="h-[480px] rounded-xl"
        markers={markers}
        zoom={9}
      />
      <p className="text-xs text-muted-foreground">
        Green dots: approved · blue: awaiting checks · grey: unfinished applications · purple: bookings · red: bookings waiting
        for a cleaner. Places are coloured by coverage. Points sit at the centre of each postcode district, not home addresses.
      </p>
    </div>
  );
}

/** Applicants Operations should call, with a quick contact log. */
export function WorkforceFollowUp({ cleaners }: { cleaners: WorkforceCleaner[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full min-w-[1100px] text-sm">
        <thead className="border-b bg-muted/40 text-left text-xs uppercase text-muted-foreground">
          <tr>
            <th className="px-4 py-2">Applicant</th>
            <th className="px-4 py-2">Furthest step</th>
            <th className="px-4 py-2">Where</th>
            <th className="px-4 py-2">Activity</th>
            <th className="px-4 py-2">Suggested action</th>
            <th className="px-4 py-2">Contact log</th>
          </tr>
        </thead>
        <tbody>
          {cleaners.length ? (
            cleaners.map((cleaner) => (
              <tr className="border-b align-top last:border-0" key={cleaner.id}>
                <td className="px-4 py-3">
                  <Link className="font-medium hover:underline" href={`/admin/cleaner/${cleaner.id}`}>
                    {cleaner.name}
                  </Link>
                  <p className="break-all text-muted-foreground">
                    <a className="hover:underline" href={`mailto:${cleaner.email}`}>
                      {cleaner.email}
                    </a>
                  </p>
                  {cleaner.phone ? (
                    <a className="text-primary hover:underline" href={`tel:${cleaner.phone}`}>
                      {cleaner.phone}
                    </a>
                  ) : null}
                </td>
                <td className="px-4 py-3">{cleaner.furthestStep}</td>
                <td className="px-4 py-3">
                  {cleaner.areas.length ? cleaner.areas.join(", ") : <span className="text-muted-foreground">Not given yet</span>}
                  {cleaner.town ? <p className="text-xs text-muted-foreground">{cleaner.town}</p> : null}
                </td>
                <td className="px-4 py-3 text-xs">
                  <p>Signed up {cleaner.daysSinceSignup} days ago</p>
                  <p>{cleaner.lastLogin ? `Last login ${ukDateTime(cleaner.lastLogin)}` : "Never logged in"}</p>
                  <p className="text-muted-foreground">{cleaner.autoReminders} automatic reminders sent</p>
                </td>
                <td className="px-4 py-3">{cleaner.recommendedAction}</td>
                <td className="px-4 py-3">
                  <ContactLog cleanerId={cleaner.id} contacts={cleaner.contacts} />
                </td>
              </tr>
            ))
          ) : (
            <tr>
              <td className="px-4 py-6 text-center text-muted-foreground" colSpan={6}>
                No unfinished applications to follow up.
              </td>
            </tr>
          )}
        </tbody>
      </table>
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
  value == null ? <span className="text-muted-foreground">–</span> : value ? "Yes" : "No";

/** Every cleaner, filterable. */
export function WorkforceRegister({ cleaners }: { cleaners: WorkforceCleaner[] }) {
  const router = useRouter();
  const [group, setGroup] = useState<string>("all");
  const [town, setTown] = useState("all");
  const [transport, setTransport] = useState("all");
  const [search, setSearch] = useState("");
  const [showExcluded, setShowExcluded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const towns = useMemo(
    () => Array.from(new Set(cleaners.flatMap((c) => (c.town ? c.town.split(", ") : [])))).sort(),
    [cleaners],
  );
  const transports = useMemo(
    () => Array.from(new Set(cleaners.map((c) => c.transport).filter((t): t is string => Boolean(t)))).sort(),
    [cleaners],
  );
  const visible = cleaners.filter(
    (c) =>
      (showExcluded || !c.excluded) &&
      (group === "all" || c.group === group) &&
      (town === "all" || (c.town ?? "").split(", ").includes(town)) &&
      (transport === "all" || c.transport === transport) &&
      (!search.trim() ||
        `${c.name} ${c.email} ${c.areas.join(" ")}`.toLowerCase().includes(search.trim().toLowerCase())),
  );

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

  const select = "rounded-md border bg-background px-2 py-1 text-sm";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className={cn(select, "w-56")} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email, postcode" value={search} />
        <select className={select} onChange={(e) => setGroup(e.target.value)} value={group}>
          <option value="all">All groups</option>
          {WORKFORCE_GROUPS.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
        <select className={select} onChange={(e) => setTown(e.target.value)} value={town}>
          <option value="all">All places</option>
          {towns.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select className={select} onChange={(e) => setTransport(e.target.value)} value={transport}>
          <option value="all">Any transport</option>
          {transports.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-sm">
          <input checked={showExcluded} onChange={(e) => setShowExcluded(e.target.checked)} type="checkbox" />
          Show test accounts
        </label>
        <span className="text-sm text-muted-foreground">{visible.length} shown</span>
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[1600px] text-sm">
          <thead className="border-b bg-muted/40 text-left text-xs uppercase text-muted-foreground">
            <tr>
              {["Cleaner", "Group / stage", "Where", "Travel", "Kit", "Experience", "Services", "Hours", "Availability", "Outstanding", "Report"].map(
                (header) => (
                  <th className="px-3 py-2" key={header}>
                    {header}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {visible.map((c) => (
              <tr className={cn("border-b align-top last:border-0", c.excluded && "opacity-60")} key={c.id}>
                <td className="px-3 py-2">
                  <Link className="font-medium hover:underline" href={`/admin/cleaner/${c.id}`}>
                    {c.name}
                  </Link>
                  <p className="break-all text-xs text-muted-foreground">{c.email}</p>
                  {c.inactive ? <Pill tone="warn">Inactive</Pill> : null}
                </td>
                <td className="px-3 py-2">
                  <Pill tone={c.group === "Approved and ready" ? "good" : c.group.startsWith("Submitted") ? undefined : "muted"}>
                    {c.group}
                  </Pill>
                  <p className="mt-1 text-xs text-muted-foreground">{c.stage}</p>
                  {c.group === "Application not submitted" ? <p className="text-xs">{c.furthestStep}</p> : null}
                </td>
                <td className="px-3 py-2">
                  {c.areas.length ? c.areas.join(", ") : <span className="text-muted-foreground">–</span>}
                  {c.town ? <p className="text-xs text-muted-foreground">{c.town}</p> : null}
                  {c.milesFromBirmingham != null ? (
                    <p className="text-xs text-muted-foreground">{c.milesFromBirmingham} mi from Birmingham</p>
                  ) : null}
                </td>
                <td className="px-3 py-2">
                  {c.transport ?? <span className="text-muted-foreground">–</span>}
                  {c.radiusMiles != null ? <p className="text-xs text-muted-foreground">up to {c.radiusMiles} mi</p> : null}
                </td>
                <td className="px-3 py-2">
                  {c.kit ?? <span className="text-muted-foreground">–</span>}
                  {c.canCarryKit ? <p className="text-xs text-muted-foreground">Can carry kit: {c.canCarryKit}</p> : null}
                </td>
                <td className="px-3 py-2">
                  {c.experienceLevel ?? <span className="text-muted-foreground">–</span>}
                  {c.priorWork ? <p className="text-xs text-muted-foreground">{c.priorWork.replace("_", " ")}</p> : null}
                  {c.needsTraining ? <Pill tone="warn">Needs training</Pill> : null}
                  {c.specialistReady ? <Pill tone="good">Specialist-ready</Pill> : null}
                </td>
                <td className="max-w-[220px] px-3 py-2 text-xs">{c.services.join(", ") || <span className="text-muted-foreground">–</span>}</td>
                <td className="px-3 py-2">
                  {c.hoursBand ?? <span className="text-muted-foreground">–</span>}
                  {c.hoursType ? <p className="text-xs text-muted-foreground">{c.hoursType}</p> : null}
                </td>
                <td className="px-3 py-2 text-xs">
                  <p>{c.availabilityDays ?? "–"}</p>
                  <p className="text-muted-foreground">
                    Weekends {yn(c.weekends)} · Eve {yn(c.evenings)} · Short notice {yn(c.shortNotice)}
                  </p>
                </td>
                <td className="max-w-[240px] px-3 py-2 text-xs">
                  {c.outstanding.length ? c.outstanding.join("; ") : c.group === "Approved and ready" ? c.recommendedAction : "–"}
                </td>
                <td className="px-3 py-2">
                  <button
                    className="text-xs text-primary hover:underline disabled:opacity-60"
                    disabled={busyId === c.id}
                    onClick={() => toggleExcluded(c)}
                    type="button"
                  >
                    {c.excluded ? "Count in report" : "Leave out (test)"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
