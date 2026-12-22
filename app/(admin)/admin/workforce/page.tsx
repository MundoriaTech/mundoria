import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileClock,
  FileX2,
  MoonStar,
  UserCheck,
  UsersRound,
  XCircle,
} from "lucide-react";

import { CoverageDonut, DemandSupplyChart, RecruitmentFunnel } from "@/components/admin/workforce-charts";
import {
  CoverageTable,
  RecruitmentPriorityTable,
  SectionNav,
  ServiceRiskTable,
  WorkforceFollowUp,
  WorkforceMap,
  WorkforceRegister,
} from "@/components/admin/workforce-report";
import { ukDateTime } from "@/lib/admin/format";
import { loadWorkforceReport, type ReadinessVerdict, type WorkforceCleaner } from "@/lib/admin/workforce";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "Workforce report" };

const CARD = "rounded-[1.25rem] border border-[#EDEAF5] bg-white shadow-[0_4px_12px_rgba(82,64,150,0.05)]";

function Tile({
  hint,
  icon: Icon,
  label,
  tone,
  value,
}: {
  hint?: string;
  icon: typeof UsersRound;
  label: string;
  tone?: "good" | "bad";
  value: number | string;
}) {
  return (
    <div className={cn(CARD, "flex min-w-0 gap-3 p-4 sm:p-5")}>
      <div
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
          tone === "good" ? "bg-[#dcfce7]" : tone === "bad" ? "bg-[#fee2e2]" : "bg-[#EAE7F5]",
        )}
      >
        <Icon
          className={cn("h-5 w-5", tone === "good" ? "text-[#15803d]" : tone === "bad" ? "text-[#b91c1c]" : "text-[#524096]")}
          strokeWidth={1.8}
        />
      </div>
      <div className="min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#6f6a82]">{label}</p>
        <p className="mt-1 text-2xl font-semibold tracking-[-0.03em] text-[#1E1848]">{value}</p>
        {hint ? <p className="mt-0.5 text-xs leading-snug text-[#8b8798]">{hint}</p> : null}
      </div>
    </div>
  );
}

function Section({
  children,
  hint,
  id,
  number,
  title,
}: {
  children: React.ReactNode;
  hint?: string;
  id: string;
  number: number;
  title: string;
}) {
  return (
    <section
      className="scroll-mt-6 space-y-4 rounded-[1.5rem] border border-[#e8e0f4] bg-white p-4 shadow-[0_12px_28px_rgba(49,44,121,0.04)] sm:p-6"
      data-wf-section={id}
    >
      <div className="flex items-start gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#524096] text-sm font-semibold text-white">
          {number}
        </span>
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#1c133b]">{title}</h2>
          {hint ? <p className="text-sm text-[#5a5470]">{hint}</p> : null}
        </div>
      </div>
      {children}
    </section>
  );
}

function Panel({ children, className, title }: { children: React.ReactNode; className?: string; title: string }) {
  return (
    <div className={cn("min-w-0 rounded-[1.25rem] border border-[#EDEAF5] bg-[#FBFAFD] p-4 sm:p-5", className)}>
      <p className="mb-3 text-sm font-semibold text-[#1c133b]">{title}</p>
      {children}
    </div>
  );
}

function SubHeading({ children }: { children: React.ReactNode }) {
  return <p className="pt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C69C66]">{children}</p>;
}

type SplitRow = { all: number; approved: number; label: string };

/** Breakdown bars. Two series (approved, everyone who answered) with a legend; values in text inks. */
function Breakdown({ base, rows, title }: { base?: number; rows: SplitRow[]; title: string }) {
  const total = base ?? (rows.reduce((sum, row) => sum + row.all, 0) || 1);
  return (
    <div className={cn(CARD, "p-4")}>
      <div className="mb-3 flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-[#1c133b]">{title}</p>
        <div className="flex shrink-0 items-center gap-2 text-[10.5px] text-[#6f6a82]">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-[#524096]" />
            Approved
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-[#CFC8E8]" />
            All
          </span>
        </div>
      </div>
      <ul className="space-y-2.5 text-sm">
        {rows.length ? (
          rows.map((row) => (
            <li key={row.label} title={`${row.label}: ${row.approved} approved of ${row.all}`}>
              <div className="flex justify-between gap-3">
                <span className={cn("text-[#1c133b]", row.label === "Not recorded" && "text-[#8b8798]")}>{row.label}</span>
                <span className="whitespace-nowrap tabular-nums">
                  <span className="font-semibold text-[#1E1848]">{row.approved}</span>
                  <span className="text-[#8b8798]"> / {row.all}</span>
                </span>
              </div>
              <div className="relative mt-1 h-2 rounded-full bg-[#F1EFF7]">
                <div className="absolute h-2 rounded-full bg-[#CFC8E8]" style={{ width: `${(row.all / total) * 100}%` }} />
                <div className="absolute h-2 rounded-full bg-[#524096]" style={{ width: `${(row.approved / total) * 100}%` }} />
              </div>
            </li>
          ))
        ) : (
          <li className="text-[#8b8798]">Nothing recorded yet.</li>
        )}
      </ul>
    </div>
  );
}

/** Single-figure list (e.g. data gaps): one series, no legend. */
function CountList({ rows, title, tone = "warn" }: { rows: Array<[string, number]>; title: string; tone?: "brand" | "warn" }) {
  const max = Math.max(1, ...rows.map(([, n]) => n));
  return (
    <div className={cn(CARD, "p-4")}>
      <p className="mb-3 text-sm font-semibold text-[#1c133b]">{title}</p>
      <ul className="space-y-2.5 text-sm">
        {rows.length ? (
          rows.map(([label, n]) => (
            <li key={label}>
              <div className="flex justify-between gap-3">
                <span className="text-[#1c133b]">{label}</span>
                <span className="font-semibold tabular-nums text-[#1E1848]">{n}</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-[#F1EFF7]">
                <div className={cn("h-2 rounded-full", tone === "brand" ? "bg-[#524096]" : "bg-[#d97706]")} style={{ width: `${(n / max) * 100}%` }} />
              </div>
            </li>
          ))
        ) : (
          <li className="text-[#8b8798]">No gaps.</li>
        )}
      </ul>
    </div>
  );
}

const isApproved = (c: WorkforceCleaner) => c.group === "Approved and ready";

function tally(cleaners: WorkforceCleaner[], pick: (c: WorkforceCleaner) => string | null, order?: string[]): SplitRow[] {
  const rows = new Map<string, SplitRow>();
  for (const c of cleaners) {
    const label = pick(c) ?? "Not recorded";
    const row = rows.get(label) ?? { all: 0, approved: 0, label };
    row.all += 1;
    if (isApproved(c)) row.approved += 1;
    rows.set(label, row);
  }
  const rank = (label: string) => (label === "Not recorded" ? 999 : order ? order.indexOf(label) + 1 || 99 : 0);
  return Array.from(rows.values()).sort((a, b) => rank(a.label) - rank(b.label) || b.all - a.all);
}

function multi(cleaners: WorkforceCleaner[], checks: Array<[string, (c: WorkforceCleaner) => boolean]>): SplitRow[] {
  return checks.map(([label, test]) => ({
    all: cleaners.filter(test).length,
    approved: cleaners.filter((c) => isApproved(c) && test(c)).length,
    label,
  }));
}

const VERDICT_STYLE = {
  bad: { Icon: XCircle, bg: "bg-[#fef2f2]", border: "border-[#fecaca]", ink: "text-[#b91c1c]", label: "Action needed" },
  good: { Icon: CheckCircle2, bg: "bg-[#f0fdf4]", border: "border-[#bbf7d0]", ink: "text-[#15803d]", label: "On track" },
  warn: { Icon: AlertTriangle, bg: "bg-[#fffbeb]", border: "border-[#fde68a]", ink: "text-[#b45309]", label: "Watch" },
} as const;

function Verdict({ children, question, verdict }: { children?: React.ReactNode; question: string; verdict: ReadinessVerdict }) {
  const style = VERDICT_STYLE[verdict.status];
  return (
    <div className={cn("min-w-0 rounded-[1.25rem] border p-4 sm:p-5", style.bg, style.border)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#6f6a82]">{question}</p>
        <span className={cn("flex shrink-0 items-center gap-1 text-xs font-semibold", style.ink)}>
          <style.Icon className="h-4 w-4" strokeWidth={2} />
          {style.label}
        </span>
      </div>
      <p className="mt-2 text-lg font-semibold leading-snug text-[#1c133b]">{verdict.title}</p>
      <p className="mt-1 text-sm leading-relaxed text-[#5a5470]">{verdict.detail}</p>
      {children}
    </div>
  );
}

const NAV = [
  ["overview", "Overview"],
  ["readiness", "Readiness & gaps"],
  ["coverage", "Coverage map"],
  ["capabilities", "What cleaners can do"],
  ["follow-up", "Follow-up"],
  ["register", "Cleaner register"],
] as const;

export default async function WorkforceReportPage() {
  const report = await loadWorkforceReport();
  const { readiness } = report;
  const counted = report.cleaners.filter((c) => !c.excluded);
  const approved = counted.filter(isApproved);
  const available = approved.filter((c) => c.available);
  const submitted = counted.filter((c) => c.group === "Submitted, checks in progress");
  const unfinished = counted.filter((c) => c.group === "Application not submitted");
  const inactive = counted.filter((c) => c.inactive);
  const recorded = counted.filter((c) => c.group !== "Application not submitted" || c.locationSource);
  const followUp = [...unfinished].sort((a, b) => b.stepRank - a.stepRank || a.daysSinceSignup - b.daysSinceSignup);
  const coverage = { Limited: 0, None: 0, Strong: 0 };
  for (const place of report.places) coverage[place.coverage] += 1;
  const yesNo = (value: boolean | null) => (value == null ? null : value ? "Yes" : "No");
  const withHours = recorded.filter((c) => c.availabilityDays);

  const serviceNames = Array.from(new Set(recorded.flatMap((c) => c.services))).sort();
  const equipmentNames = Array.from(new Set(recorded.flatMap((c) => c.equipmentTypes))).sort();
  const priorLabels: Record<string, string> = {
    commercial: "Commercial / contract cleaning",
    company: "Worked for a cleaning company",
    none: "No, only my own / family homes",
    self_employed: "Self-employed with own clients",
  };

  const gaps: Array<[string, number]> = [
    ["Approved but no availability set", approved.filter((c) => !c.availabilityDays).length],
    ["Approved but payouts not set up", approved.filter((c) => !c.payoutsReady).length],
    ["Approved and not logged in for 30+ days", approved.filter((c) => c.inactive).length],
    ["Submitted with checks outstanding", submitted.length],
    ["Unfinished, no location yet", unfinished.filter((c) => !c.areas.length).length],
    ["Unfinished, not logged in for 14+ days", unfinished.filter((c) => c.inactive).length],
    ["Transport not recorded", recorded.filter((c) => !c.transport).length],
    ["Previous experience not recorded (new question)", recorded.filter((c) => !c.priorWork).length],
    ["Job types not recorded (new question)", recorded.filter((c) => !c.bookingPreferences.length).length],
    ["Working areas the map can’t place", counted.filter((c) => c.areas.length > c.points.length).length],
  ];

  const funnel = [
    { hint: "Every cleaner account", label: "Registered", value: counted.length },
    { hint: "Did anything after creating an account", label: "Started application", value: counted.filter((c) => c.stepRank > 0 || c.group !== "Application not submitted").length },
    { hint: "Approved + awaiting checks", label: "Submitted", value: approved.length + submitted.length },
    { hint: "Checks passed", label: "Approved", value: approved.length },
    { hint: "Approved with availability and areas set", label: "Approved & available", value: available.length },
  ];
  const tf = (label: string, test: (c: WorkforceCleaner) => boolean): [string, (c: WorkforceCleaner) => boolean] => [label, test];

  return (
    <div className="min-w-0 space-y-5">
      <div
        className="relative flex flex-col gap-3 overflow-hidden rounded-[14px] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
        style={{ background: "linear-gradient(90deg,#7F71B1 0%,#6A5BA6 55%,#524096 100%)" }}
      >
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: "repeating-linear-gradient(115deg,rgba(255,255,255,0.07) 0 70px,rgba(255,255,255,0) 70px 140px)" }}
        />
        <div className="relative">
          <h2 className="text-[22px] font-semibold leading-tight text-white">Birmingham + 50 miles</h2>
          <p className="mt-1 text-[13px] text-white/80">
            Live from the platform · updated {ukDateTime(report.generatedAt)} · {report.cleaners.length - counted.length} test
            accounts left out
          </p>
        </div>
        <a
          className="relative inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold text-[#524096] transition hover:bg-[#ECE8F6]"
          href="/api/admin/workforce/export"
        >
          <Download className="h-4 w-4" strokeWidth={2} />
          Download register (CSV)
        </a>
      </div>

      <SectionNav items={NAV} />

      <Section hint="Registered cleaners are not the same as cleaners ready to work. The funnel shows where people drop out." id="overview" number={1} title="Recruitment overview">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Tile hint="Test accounts left out" icon={UsersRound} label="Registered" value={counted.length} />
          <Tile hint="Approved + awaiting checks" icon={ClipboardCheck} label="Completed applications" value={approved.length + submitted.length} />
          <Tile
            hint={`${unfinished.filter((c) => c.stepRank >= 8).length} are past the halfway point`}
            icon={FileX2}
            label="Incomplete applications"
            value={unfinished.length}
          />
          <Tile hint="Checks or onboarding call outstanding" icon={FileClock} label="Awaiting verification" value={submitted.length} />
          <Tile hint="Checks passed" icon={UserCheck} label="Approved" value={approved.length} />
          <Tile
            hint="Approved, with availability and areas set"
            icon={CheckCircle2}
            label="Ready & available"
            tone="good"
            value={available.length}
          />
          <Tile hint="Approved: 30+ days without login · others: 14+" icon={MoonStar} label="Inactive / unresponsive" value={inactive.length} />
          <Tile
            hint={`${readiness.demand.missedLast90} never matched in the last 90 days`}
            icon={CalendarClock}
            label="Bookings waiting"
            tone={readiness.demand.waitingUpcoming ? "bad" : undefined}
            value={readiness.demand.waitingUpcoming}
          />
        </div>
        <div className="grid gap-3 lg:grid-cols-[3fr_2fr]">
          <Panel title="From registered to ready">
            <RecruitmentFunnel steps={funnel} />
          </Panel>
          <Panel title={`Coverage across ${report.places.length} places`}>
            <CoverageDonut counts={coverage} />
          </Panel>
        </div>
      </Section>

      <Section
        hint="Answers worked out live from approved cleaners and customer bookings. Each answer explains its reasoning."
        id="readiness"
        number={2}
        title="Operational readiness and recruitment gaps"
      >
        <div className="grid gap-3 lg:grid-cols-2">
          <Verdict question="Enough cleaners for demand?" verdict={readiness.demand}>
            <div className="mt-3 rounded-xl bg-white/70 p-3">
              <DemandSupplyChart
                booked={readiness.demand.bookedHoursPerWeek}
                supply={readiness.demand.supplyHoursPerWeek}
                upcoming={readiness.demand.upcomingHoursPerWeek}
              />
            </div>
          </Verdict>
          <Verdict question="Enough backup cleaners?" verdict={readiness.backup}>
            {readiness.backup.thinPlaces.length ? (
              <ul className="mt-3 divide-y divide-black/5 rounded-xl bg-white/70 text-sm">
                {readiness.backup.thinPlaces.map((p) => (
                  <li className="flex items-center justify-between gap-3 px-3 py-2" key={p.name}>
                    <span className="text-[#1c133b]">{p.name}</span>
                    <span className="whitespace-nowrap text-xs text-[#6f6a82]">
                      {p.approved} approved · {p.bookings} booking{p.bookings === 1 ? "" : "s"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Verdict>
          <Verdict question="Where to run the next campaign?" verdict={readiness.campaign}>
            {readiness.campaign.focus.length ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {readiness.campaign.focus.map((place, index) => (
                  <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#524096] ring-1 ring-[#e8e0f4]" key={place}>
                    {index + 1}. {place}
                  </span>
                ))}
                {readiness.campaign.profile.map((item) => (
                  <span className="rounded-full bg-white/70 px-3 py-1 text-xs text-[#5a5470] ring-1 ring-black/5" key={item}>
                    Looking for: {item}
                  </span>
                ))}
              </div>
            ) : null}
          </Verdict>
          <Verdict
            question="Enough cleaners, but limited equipment or transport"
            verdict={
              readiness.limited.length
                ? {
                    detail: "These places have 3+ approved cleaners, but the cleaners there are missing something that limits which jobs they can take.",
                    status: "warn",
                    title: `${readiness.limited.length} place${readiness.limited.length === 1 ? "" : "s"} with gaps`,
                  }
                : {
                    detail: "Every well-covered place has a driver, someone with their own equipment, and weekend cover.",
                    status: "good",
                    title: "No gaps in well-covered places",
                  }
            }
          >
            {readiness.limited.length ? (
              <ul className="mt-3 divide-y divide-black/5 rounded-xl bg-white/70 text-sm">
                {readiness.limited.map((p) => (
                  <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2" key={p.name}>
                    <span className="text-[#1c133b]">{p.name}</span>
                    <span className="flex flex-wrap gap-1">
                      {p.lacks.map((lack) => (
                        <span className="rounded-full bg-[#fef3c7] px-2 py-0.5 text-[11px] font-medium text-[#92400e]" key={lack}>
                          {lack}
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Verdict>
        </div>
        <div className="grid gap-3">
          <Panel title="Locations that need recruitment">
            <RecruitmentPriorityTable rows={readiness.recruit} />
          </Panel>
          <Panel title="Services we may struggle to fulfil">
            <ServiceRiskTable rows={readiness.services} />
            <p className="mt-2 text-xs text-[#8b8798]">
              No cleaner: nobody available offers it · At risk: customers book it but fewer than 3 cleaners offer it · Thin: fewer
              than 3 offer it, no bookings yet.
            </p>
          </Panel>
        </div>
      </Section>

      <Section
        hint="An approved cleaner counts for a place if they listed one of its postcode districts or it is within their travel distance (25 miles at most). Bookings count within 5 miles."
        id="coverage"
        number={3}
        title="Geographic distribution and coverage"
      >
        <WorkforceMap bookings={report.bookings} cleaners={counted} places={report.places} />
        <CoverageTable places={report.places} />
      </Section>

      <Section
        hint="Dark bars are approved cleaners; light bars include everyone who has answered (awaiting checks and unfinished applicants who reached the planning questions)."
        id="capabilities"
        number={4}
        title="What our cleaners can do"
      >
        <SubHeading>Transport and mobility</SubHeading>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <Breakdown rows={tally(recorded, (c) => c.transport)} title="How they travel" />
          <Breakdown
            base={recorded.length}
            rows={multi(recorded, [
              tf("No car (public transport / on foot)", (c) => Boolean(c.transport) && !c.transport!.startsWith("Drives (own car)")),
              tf("Can’t carry equipment to jobs", (c) => c.canCarryKit === "No"),
              tf("Travels 5 miles or less", (c) => c.radiusMiles != null && c.radiusMiles <= 5),
              tf("Covers only one postcode district", (c) => c.areas.length === 1),
            ])}
            title="Travel limits affecting job allocation"
          />
          <Breakdown
            rows={tally(
              recorded,
              (c) =>
                c.radiusMiles == null ? null : c.radiusMiles <= 5 ? "Up to 5 miles" : c.radiusMiles <= 10 ? "6–10 miles" : c.radiusMiles <= 15 ? "11–15 miles" : "Over 15 miles",
              ["Up to 5 miles", "6–10 miles", "11–15 miles", "Over 15 miles"],
            )}
            title="Maximum travel distance"
          />
        </div>

        <SubHeading>Equipment and products</SubHeading>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <Breakdown rows={tally(recorded, (c) => c.kit, ["Both", "Equipment only", "Products only", "Neither"])} title="Own equipment & products" />
          <Breakdown
            base={recorded.length}
            rows={multi(recorded, [
              tf("Own equipment (all or some)", (c) => c.ownEquipment === "Yes" || c.ownEquipment === "Some"),
              tf("Own products (all or some)", (c) => c.ownProducts === "Yes" || c.ownProducts === "Some"),
            ])}
            title="Equipment and products separately"
          />
          <Breakdown
            base={recorded.length}
            rows={multi(recorded, equipmentNames.map((name) => tf(name, (c) => c.equipmentTypes.includes(name))))}
            title="Types of equipment"
          />
        </div>

        <SubHeading>Experience and services</SubHeading>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <Breakdown
            rows={tally(recorded, (c) => c.experienceLevel, ["Under 1 year", "1–2 years", "3–5 years", "6+ years"])}
            title="Years of experience"
          />
          <Breakdown
            rows={tally(recorded, (c) => (c.priorWork ? priorLabels[c.priorWork] ?? c.priorWork : null), Object.values(priorLabels))}
            title="Previous professional cleaning"
          />
          <Breakdown
            base={submitted.length + approved.length}
            rows={multi([...approved, ...submitted], [
              tf("Needs extra training or support", (c) => Boolean(c.needsTraining)),
              tf("Ready for specialist / demanding jobs", (c) => Boolean(c.specialistReady)),
            ])}
            title="Training and specialist work"
          />
          <Breakdown
            base={recorded.length}
            rows={multi(recorded, serviceNames.map((name) => tf(name, (c) => c.services.includes(name))))
              .sort((a, b) => b.all - a.all)}
            title="Services they can deliver"
          />
        </div>

        <SubHeading>Availability and capacity</SubHeading>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <Breakdown rows={tally(recorded, (c) => c.hoursType, ["Full-time", "Part-time", "Flexible"])} title="Full-time / part-time" />
          <Breakdown
            base={withHours.length}
            rows={multi(withHours, [
              tf("Weekdays", (c) => Boolean(c.weekdays)),
              tf("Weekends", (c) => Boolean(c.weekends)),
              tf("Mornings (before 12)", (c) => Boolean(c.mornings)),
              tf("Afternoons (12–5)", (c) => Boolean(c.afternoons)),
              tf("Evenings (after 5)", (c) => Boolean(c.evenings)),
            ])}
            title="When they can work"
          />
          <div className={cn(CARD, "flex flex-col p-4")}>
            <p className="text-sm font-semibold text-[#1c133b]">Estimated hours per week</p>
            <p className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-[#1E1848]">~{readiness.demand.supplyHoursPerWeek} h</p>
            <p className="mt-1 text-xs text-[#6f6a82]">
              from {readiness.demand.availableCleaners} approved, available cleaners
              {readiness.demand.supplyAssumed ? ` (${readiness.demand.supplyAssumed} flexible or not given, counted as 10 h each)` : ""}
            </p>
            <p className="mt-auto border-t border-[#EDEAF5] pt-3 text-sm text-[#5a5470]">
              ~{recorded.reduce((sum, c) => sum + (c.estHours ?? 0), 0)} h a week from everyone who gave an hours band
            </p>
          </div>
          <Breakdown rows={tally(recorded, (c) => yesNo(c.regularWork), ["Yes", "No"])} title="Open to regular, recurring clients" />
          <Breakdown rows={tally(recorded, (c) => yesNo(c.shortNotice), ["Yes", "No"])} title="Open to short-notice jobs" />
        </div>

        <SubHeading>Applications and missing information</SubHeading>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <CountList
            rows={tally(unfinished, (c) => c.furthestStep).map((row) => [row.label, row.all] as [string, number])}
            title="Unfinished: where they stopped"
            tone="brand"
          />
          <CountList
            rows={tally(
              unfinished,
              (c) => (c.daysSinceSignup <= 7 ? "Up to a week" : c.daysSinceSignup <= 30 ? "1–4 weeks" : c.daysSinceSignup <= 90 ? "1–3 months" : "Over 3 months"),
              ["Up to a week", "1–4 weeks", "1–3 months", "Over 3 months"],
            ).map((row) => [row.label, row.all] as [string, number])}
            title="Unfinished: how long"
            tone="brand"
          />
          <CountList rows={gaps.filter(([, n]) => n > 0)} title="Missing or unverified information" />
        </div>
      </Section>

      <Section
        hint="Unfinished applications, closest to finishing first. Log every call or message so the team can see who has been chased."
        id="follow-up"
        number={5}
        title="Pending applications: Operations follow-up"
      >
        <WorkforceFollowUp cleaners={followUp} />
      </Section>

      <Section
        hint="Every cleaner account. Filter by location, status, equipment, transport, experience, service and availability. Use “Leave out (test)” for internal accounts."
        id="register"
        number={6}
        title="Cleaner register"
      >
        <WorkforceRegister cleaners={report.cleaners} />
      </Section>
    </div>
  );
}
