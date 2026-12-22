import { WorkforceFollowUp, WorkforceMap, WorkforceRegister } from "@/components/admin/workforce-report";
import { ukDateTime } from "@/lib/admin/format";
import { loadWorkforceReport, type WorkforceCleaner } from "@/lib/admin/workforce";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const metadata = { title: "Workforce report" };

function Card({ hint, label, value }: { hint?: string; label: string; value: number | string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs font-medium uppercase text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function Section({ children, hint, title }: { children: React.ReactNode; hint?: string; title: string }) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Breakdown({ rows, title }: { rows: Array<[string, number]>; title: string }) {
  const total = rows.reduce((sum, [, n]) => sum + n, 0) || 1;
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="mb-2 text-sm font-semibold">{title}</p>
      <ul className="space-y-1.5 text-sm">
        {rows.map(([label, n]) => (
          <li key={label}>
            <div className="flex justify-between gap-3">
              <span>{label}</span>
              <span className="font-medium">{n}</span>
            </div>
            <div className="mt-0.5 h-1.5 rounded-full bg-muted">
              <div className="h-1.5 rounded-full bg-primary" style={{ width: `${(n / total) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function tally(cleaners: WorkforceCleaner[], pick: (c: WorkforceCleaner) => string | null, order?: string[]) {
  const counts = new Map<string, number>();
  for (const c of cleaners) {
    const key = pick(c) ?? "Not recorded";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const rows = Array.from(counts.entries());
  return order
    ? rows.sort((a, b) => (order.indexOf(a[0]) + 1 || 99) - (order.indexOf(b[0]) + 1 || 99))
    : rows.sort((a, b) => b[1] - a[1]);
}

export default async function WorkforceReportPage() {
  const report = await loadWorkforceReport();
  const counted = report.cleaners.filter((c) => !c.excluded);
  const approved = counted.filter((c) => c.group === "Approved and ready");
  const submitted = counted.filter((c) => c.group === "Submitted, checks in progress");
  const unfinished = counted.filter((c) => c.group === "Application not submitted");
  const recorded = counted.filter((c) => c.group !== "Application not submitted" || c.locationSource);
  const followUp = [...unfinished].sort((a, b) => b.stepRank - a.stepRank || a.daysSinceSignup - b.daysSinceSignup);
  const coverage = { Limited: 0, None: 0, Strong: 0 };
  for (const place of report.places) coverage[place.coverage] += 1;
  const approvedHours = approved.reduce((sum, c) => sum + (c.estHours ?? 0), 0);
  const serviceCounts = new Map<string, number>();
  for (const service of recorded.flatMap((c) => c.services)) serviceCounts.set(service, (serviceCounts.get(service) ?? 0) + 1);
  const serviceRows = Array.from(serviceCounts.entries()).sort((a, b) => b[1] - a[1]);
  const yesNo = (value: boolean | null) => (value == null ? null : value ? "Yes" : "No");

  const gaps: Array<[string, number]> = [
    ["Approved but no availability set", approved.filter((c) => !c.availabilityDays).length],
    ["Approved but payouts not set up", approved.filter((c) => !c.payoutsReady).length],
    ["Approved and not logged in for 30+ days", approved.filter((c) => c.inactive).length],
    ["Submitted with checks outstanding", submitted.length],
    ["Unfinished, no location yet", unfinished.filter((c) => !c.areas.length).length],
    ["Unfinished, not logged in for 14+ days", unfinished.filter((c) => c.inactive).length],
    ["Working areas the map can’t place", counted.filter((c) => c.areas.length > c.points.length).length],
  ];

  return (
    <div className="min-w-0 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Live from the platform · {ukDateTime(report.generatedAt)} · {report.cleaners.length - counted.length} test accounts left out
        </p>
        <a
          className="rounded-md border bg-card px-3 py-1.5 text-sm font-medium hover:bg-muted"
          href="/api/admin/workforce/export"
        >
          Download register (CSV)
        </a>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card hint="Can receive jobs today" label="Approved and ready" value={approved.length} />
        <Card hint="Application in, checks outstanding" label="Awaiting checks" value={submitted.length} />
        <Card
          hint={`${unfinished.filter((c) => c.stepRank >= 8).length} are past the halfway point`}
          label="Not submitted"
          value={unfinished.length}
        />
        <Card hint="Estimated from preferred hours bands" label="Approved hours / week" value={approvedHours ? `~${approvedHours}` : "–"} />
        <Card label="Places with strong cover" value={coverage.Strong} hint="3+ approved cleaners" />
        <Card label="Places with limited cover" value={coverage.Limited} hint="1–2 approved cleaners" />
        <Card label="Places with no cover" value={coverage.None} hint={`of ${report.places.length} places within 50 miles`} />
        <Card
          hint="Bookings in the last 90 days that were still waiting"
          label="Waiting for a cleaner"
          value={report.bookings.filter((b) => b.waiting).length}
        />
      </div>

      <Section
        hint="Approved and submitted cleaners, plus unfinished applicants who have reached the planning questions."
        title="What our cleaners can do"
      >
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <Breakdown rows={tally(recorded, (c) => c.transport)} title="Transport" />
          <Breakdown rows={tally(recorded, (c) => c.kit, ["Both", "Equipment only", "Products only", "Neither"])} title="Own equipment & products" />
          <Breakdown
            rows={tally(recorded, (c) => c.experienceLevel, ["Under 1 year", "1–2 years", "3–5 years", "6+ years"])}
            title="Experience"
          />
          <Breakdown rows={tally(recorded, (c) => c.hoursType, ["Full-time", "Part-time", "Flexible"])} title="Hours wanted" />
          <Breakdown rows={tally(recorded, (c) => yesNo(c.weekends))} title="Weekend availability" />
          <Breakdown rows={tally(recorded, (c) => yesNo(c.shortNotice))} title="Short-notice jobs" />
          <Breakdown rows={serviceRows} title="Services offered" />
          <Breakdown rows={tally(unfinished, (c) => c.furthestStep)} title="Unfinished: furthest step" />
          <Breakdown rows={gaps.filter(([, n]) => n > 0)} title="Data gaps" />
        </div>
      </Section>

      <Section
        hint="Approved cleaners count for a place if they listed one of its postcode districts or it sits inside their travel distance (25 miles at most). Bookings are counted within 5 miles."
        title="Coverage by place"
      >
        <WorkforceMap bookings={report.bookings} cleaners={counted} places={report.places} />
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[1000px] text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs uppercase text-muted-foreground">
              <tr>
                {["Place", "Miles", "Coverage", "Approved", "Awaiting checks", "Unfinished nearby", "Bookings (90 days)", "Recommendation"].map((h) => (
                  <th className="px-3 py-2" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...report.places]
                .sort((a, b) => a.miles - b.miles)
                .map((place) => (
                  <tr className="border-b align-top last:border-0" key={place.name}>
                    <td className="px-3 py-2">
                      <p className="font-medium">{place.name}</p>
                      <p className="text-xs text-muted-foreground">{place.districts.join(" ")}</p>
                    </td>
                    <td className="px-3 py-2">{place.miles}</td>
                    <td className="px-3 py-2">
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-xs font-medium",
                          place.coverage === "Strong" && "bg-[#dcfce7] text-[#166534]",
                          place.coverage === "Limited" && "bg-[#fef3c7] text-[#92400e]",
                          place.coverage === "None" && "bg-[#fee2e2] text-[#991b1b]",
                        )}
                      >
                        {place.coverage}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {place.approved.length ? `${place.approved.length}: ${place.approved.join(", ")}` : "0"}
                    </td>
                    <td className="px-3 py-2">{place.pipeline}</td>
                    <td className="px-3 py-2">{place.unfinishedNearby}</td>
                    <td className="px-3 py-2">
                      {place.bookings}
                      {place.waiting ? <span className="text-xs text-[#991b1b]"> ({place.waiting} waiting)</span> : null}
                    </td>
                    <td className="px-3 py-2">{place.recommendation}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section
        hint="Unfinished applications, closest to finishing first. Log each call or message so the team can see who has been chased."
        title="Operations follow-up"
      >
        <WorkforceFollowUp cleaners={followUp} />
      </Section>

      <Section hint="Every cleaner account. Use “Leave out (test)” for internal or test accounts." title="Cleaner register">
        <WorkforceRegister cleaners={report.cleaners} />
      </Section>
    </div>
  );
}
