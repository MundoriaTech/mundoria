import Link from "next/link";
import { requirePermission } from "@/lib/admin/permissions";
import { crmReconciliationEnabled } from "@/lib/zoho/crm-reconciliation";

export const dynamic = "force-dynamic";
export default async function CrmSyncPage() {
  const auth = await requirePermission("settings:write");
  if (!auth) return <p>Management access is required.</p>;
  const since = new Date(Date.now()-86400000).toISOString();
  const outcomes = ["created","updated","skipped","failed"];
  const [run,pending,failed, ...counts] = await Promise.all([
    auth.admin.from("zoho_crm_reconcile_runs").select("run_date,phase,enqueued,started_at,finished_at,last_progress_at").order("run_date",{ascending:false}).limit(1).maybeSingle(),
    auth.admin.from("zoho_sync_jobs").select("id",{count:"exact",head:true}).eq("kind","crm_record").is("completed_at",null).is("failed_at",null),
    auth.admin.from("zoho_crm_records").select("entity_type,entity_id,error_code,last_checked_at").eq("outcome","failed").order("last_checked_at",{ascending:false}).limit(100),
    ...outcomes.map(o=>auth.admin.from("zoho_crm_sync_log").select("id",{count:"exact",head:true}).eq("outcome",o).gte("created_at",since)),
  ]);
  if ([run,pending,failed,...counts].some(r=>r.error)) return <p>CRM monitoring is not available. Apply the reconciliation migration and check database access.</p>;
  return <div className="space-y-5"><Link href="/admin/system-health" className="underline">System health</Link><h1 className="text-2xl font-semibold">CRM synchronization</h1>
    <p>Worker {crmReconciliationEnabled()?"enabled":"disabled"}. Daily reconciliation starts after 02:00 Europe/London and resumes in batches on the existing five-minute heartbeat.</p>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">{[...outcomes.map((o,i)=>[o,counts[i].count??0]),["pending",pending.count??0]].map(([label,value])=><div key={label} className="rounded-xl border p-4"><p className="text-sm capitalize">{label}</p><strong>{value}</strong></div>)}</div>
    <p className="text-sm">Created, updated, skipped and failed are attempts in the last 24 hours. Pending is the current queue. A queued reconciliation is not proof that all records reached CRM.</p>
    <p>{run.data?`Latest run: ${run.data.run_date}; ${run.data.enqueued} records queued; ${run.data.finished_at?"all pages queued":"paging in progress"}; last progress ${run.data.last_progress_at}.`:"No reconciliation has started yet."}</p>
    <h2 className="text-lg font-semibold">Records requiring attention</h2>
    <div className="overflow-auto"><table className="w-full text-left text-sm"><thead><tr><th>Type</th><th>Mundoria ID</th><th>Error code</th><th>Last attempt</th></tr></thead><tbody>{failed.data?.map(r=><tr key={`${r.entity_type}:${r.entity_id}`} className="border-t"><td>{r.entity_type}</td><td className="p-2 font-mono">{r.entity_id}</td><td>{r.error_code}</td><td>{r.last_checked_at}</td></tr>)}</tbody></table></div>
    {!failed.data?.length&&<p>No records currently marked failed.</p>}<p className="text-sm">Temporary failures retry automatically. After correcting a configuration error, the next daily reconciliation queues the latest record again. This screen never sends emails.</p>
  </div>;
}
