import Link from "next/link";
import { loadCronHealth } from "@/lib/admin/system-health";
import { bookingsReady } from "@/lib/zoho/onboarding-call";
import { isZohoCrmConfigured } from "@/lib/zoho/crm";
import { isZohoRecruitConfigured } from "@/lib/zoho/recruit";
import { requirePermission } from "@/lib/admin/permissions";
import { crmReconciliationEnabled } from "@/lib/zoho/crm-reconciliation";

export const dynamic = "force-dynamic";
export default async function CrmSyncPage() {
  const auth = await requirePermission("settings:write");
  if (!auth) return <p>Management access is required.</p>;
  const since = new Date(Date.now() - 86400000).toISOString();
  const outcomes = ["created", "updated", "skipped", "failed"];
  const kinds = ["cleaner_snapshot", "onboarding_call"];
  const [health, queues, blocked, run, pending, failed, ...counts] =
    await Promise.all([
      loadCronHealth(),
      Promise.all(
        kinds.map((k) =>
          auth.admin
            .from("zoho_sync_jobs")
            .select("id", { count: "exact", head: true })
            .eq("kind", k)
            .is("completed_at", null)
            .is("failed_at", null),
        ),
      ),
      auth.admin
        .from("zoho_sync_jobs")
        .select("kind,failed_at,attempts")
        .in("kind", kinds)
        .gte("failed_at", since)
        .order("failed_at", { ascending: false })
        .limit(50),
      auth.admin
        .from("zoho_crm_reconcile_runs")
        .select(
          "run_date,phase,enqueued,started_at,finished_at,last_progress_at",
        )
        .order("run_date", { ascending: false })
        .limit(1)
        .maybeSingle(),
      auth.admin
        .from("zoho_sync_jobs")
        .select("id", { count: "exact", head: true })
        .eq("kind", "crm_record")
        .is("completed_at", null)
        .is("failed_at", null),
      auth.admin
        .from("zoho_crm_records")
        .select("entity_type,entity_id,error_code,last_checked_at")
        .eq("outcome", "failed")
        .order("last_checked_at", { ascending: false })
        .limit(100),
      ...outcomes.map((o) =>
        auth.admin
          .from("zoho_crm_sync_log")
          .select("id", { count: "exact", head: true })
          .eq("outcome", o)
          .gte("created_at", since),
      ),
    ]);
  const heartbeat = health.find((job) => job.id === "run-outreach");
  if (
    [...queues, blocked, run, pending, failed, ...counts].some((r) => r.error)
  )
    return (
      <p>
        CRM monitoring is not available. Apply the reconciliation migration and
        check database access.
      </p>
    );
  return (
    <div className="space-y-5">
      <Link href="/admin/system-health" className="underline">
        System health
      </Link>
      <h1 className="text-2xl font-semibold">Zoho sync</h1>
      <section className="space-y-2 rounded-xl border p-4">
        <h2 className="font-semibold">Connection checks</h2>
        <p>
          Scheduled worker {heartbeat?.status ?? "unknown"}. Last successful run{" "}
          {heartbeat?.lastSuccessAt ?? "not recorded"}.
        </p>
        <p>
          CRM sync{" "}
          {crmReconciliationEnabled()
            ? isZohoCrmConfigured()
              ? "configured"
              : "missing credentials"
            : "switched off"}
          . The daily check starts after 02:00 UK time and continues every five
          minutes.
        </p>
        <p>
          Recruit{" "}
          {isZohoRecruitConfigured() ? "configured" : "missing credentials"}.{" "}
          {queues[0].count ?? 0} cleaner updates waiting.
          {process.env.ZOHO_RECRUIT_CLEANER_OPENING_ID?.trim()
            ? " Opening selected."
            : " No opening selected."}
        </p>
        <p>
          Bookings {bookingsReady() ? "configured" : "off or missing settings"}.{" "}
          {queues[1].count ?? 0} appointment updates waiting.
        </p>
        <p className="text-sm">
          These checks show saved settings. Confirm a test record in each app
          before relying on delivery.
        </p>
        {blocked.data?.length ? (
          <div role="alert">
            <strong>
              Cleaner or appointment sync failed in the last 24 hours
            </strong>
            <p>
              Check the existing appointment in Bookings before retrying. A
              request may have reached Zoho.
            </p>
            <ul>
              {blocked.data.map((row, i) => (
                <li key={i}>
                  {row.kind === "onboarding_call"
                    ? "Onboarding call"
                    : "Recruit"}{" "}
                  · {row.failed_at} · {row.attempts} attempts
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
      <h2 className="text-lg font-semibold">CRM activity</h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          ...outcomes.map((o, i) => [o, counts[i].count ?? 0]),
          ["pending", pending.count ?? 0],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border p-4">
            <p className="text-sm capitalize">{label}</p>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <p className="text-sm">
        Created, updated, skipped and failed are attempts in the last 24 hours.
        Pending is the current queue. A queued reconciliation is not proof that
        all records reached CRM.
      </p>
      <p>
        {run.data
          ? `Latest run on ${run.data.run_date} · ${run.data.enqueued} records queued · ${run.data.finished_at ? "all pages queued" : "paging in progress"} · last progress ${run.data.last_progress_at}.`
          : "No reconciliation has started yet."}
      </p>
      <h2 className="text-lg font-semibold">Records requiring attention</h2>
      <div className="overflow-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th>Type</th>
              <th>Mundoria ID</th>
              <th>Error code</th>
              <th>Last attempt</th>
            </tr>
          </thead>
          <tbody>
            {failed.data?.map((r) => (
              <tr key={`${r.entity_type}:${r.entity_id}`} className="border-t">
                <td>{r.entity_type}</td>
                <td className="p-2 font-mono">{r.entity_id}</td>
                <td>{r.error_code}</td>
                <td>{r.last_checked_at}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!failed.data?.length && <p>No records currently marked failed.</p>}
      <p className="text-sm">
        Temporary failures retry automatically. After correcting a configuration
        error, the next daily reconciliation queues the latest record again.
        This screen never sends emails.
      </p>
    </div>
  );
}
