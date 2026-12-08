import Link from "next/link";
import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/admin/auth";
import { ukDateTime } from "@/lib/admin/format";
import { adminRolesOf } from "@/lib/admin/permissions";
import { loadSystemHealth } from "@/lib/admin/system-health";
import { cn } from "@/lib/utils";

export const metadata = { title: "System health" };
export const dynamic = "force-dynamic";

function pill(ok: boolean, tone: "amber" | "neutral" | "ok" | "bad" = ok ? "ok" : "bad") {
  if (tone === "amber") return "bg-amber-100 text-amber-900 ring-amber-200";
  if (tone === "neutral") return "bg-slate-100 text-slate-700 ring-slate-200";
  if (tone === "ok") return "bg-emerald-50 text-emerald-800 ring-emerald-200";
  return "bg-red-50 text-red-800 ring-red-200";
}

function cronStatusLabel(status: "failed" | "fresh" | "stale" | "unknown") {
  if (status === "stale") return "Stale";
  if (status === "failed") return "Failed";
  if (status === "fresh") return "Fresh";
  return "No heartbeat";
}

export default async function AdminSystemHealthPage() {
  const auth = await requireAdmin();
  if (!auth) redirect("/admin/login");
  const roles = adminRolesOf(auth.profile);
  if (!roles.includes("management") && !roles.includes("finance")) {
    redirect("/admin/dashboard");
  }

  const health = await loadSystemHealth();
  const staleCount = health.staleCronIds.length;
  const integrationDown = health.integrations.filter((row) => !row.ok).length;

  return (
    <div className="min-w-0 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-[#524096]">
            {staleCount
              ? `${staleCount} scheduled job${staleCount === 1 ? "" : "s"} overdue`
              : "All tracked jobs have recent heartbeats"}
            {" · "}
            {integrationDown
              ? `${integrationDown} integration check${integrationDown === 1 ? "" : "s"} need attention`
              : "Integration checks look healthy"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs font-semibold">
          <Link
            className="rounded-full border border-[#EDEAF5] bg-[#fbf9ff] px-3 py-1.5 text-[#524096] hover:border-[#524096]"
            href="/admin/action-centre?type=cron_stale"
          >
            Cron tasks
          </Link>
          <Link
            className="rounded-full border border-[#EDEAF5] bg-[#fbf9ff] px-3 py-1.5 text-[#524096] hover:border-[#524096]"
            href="/admin/action-centre?type=integration_degraded"
          >
            Integration tasks
          </Link>
          <Link
            className="rounded-full border border-[#EDEAF5] bg-[#fbf9ff] px-3 py-1.5 text-[#524096] hover:border-[#524096]"
            href="/admin/delivery"
          >
            Delivery
          </Link>
          <Link
            className="rounded-full border border-[#EDEAF5] bg-[#fbf9ff] px-3 py-1.5 text-[#524096] hover:border-[#524096]"
            href="/admin/voice"
          >
            Voice / Zoho
          </Link>
          <Link
            className="rounded-full border border-[#EDEAF5] bg-[#fbf9ff] px-3 py-1.5 text-[#524096] hover:border-[#524096]"
            href="/admin/audit?source=cron"
          >
            Cron audit
          </Link>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[#524096]">
          Integrations
        </h2>
        <div className="flex flex-wrap gap-2">
          {health.integrations.map((check) => (
            <div
              className={cn(
                "max-w-full rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset",
                pill(check.ok),
              )}
              key={check.id}
              title={check.detail}
            >
              <span>{check.label}</span>
              <span className="ml-2 font-normal opacity-80">
                {check.ok ? "OK" : check.detail}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[#524096]">
          Scheduled jobs
        </h2>
        <div className="overflow-x-auto rounded-xl border border-[#EDEAF5] bg-white">
          <table className="min-w-[680px] w-full text-left text-sm">
            <thead className="border-b border-[#EDEAF5] bg-[#fbf9ff] text-xs uppercase tracking-wide text-[#524096]">
              <tr>
                <th className="px-4 py-3 font-semibold">Job</th>
                <th className="px-4 py-3 font-semibold">Schedule</th>
                <th className="px-4 py-3 font-semibold">Last success</th>
                <th className="px-4 py-3 font-semibold">Last result</th>
                <th className="px-4 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {health.crons.map((row) => (
                <tr className="border-b border-[#F3F0FA] last:border-0" key={row.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-[#1c133b]">{row.title}</div>
                    <div className="text-xs text-[#7a6ea0]">{row.auditAction}</div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-[#524096]">
                    {row.schedule}
                  </td>
                  <td className="px-4 py-3 text-[#524096]">
                    {row.lastSuccessAt ? ukDateTime(row.lastSuccessAt) : "Never"}
                  </td>
                  <td className="px-4 py-3 text-[#524096]">
                    {row.lastResult ?? "—"}
                    {row.lastFailedAt && row.lastResult === "failed"
                      ? ` · ${ukDateTime(row.lastFailedAt)}`
                      : ""}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={cn(
                        "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset",
                        pill(row.status === "fresh", {
                          failed: "bad",
                          fresh: "ok",
                          stale: "amber",
                          unknown: "neutral",
                        }[row.status] as "amber" | "neutral" | "ok" | "bad"),
                      )}
                    >
                      {cronStatusLabel(row.status)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-[#7a6ea0]">
          Heartbeats land in the audit trail after each cron-job.org run. A job
          is stale when its last success is older than twice its expected
          cadence.
        </p>
      </section>
    </div>
  );
}
