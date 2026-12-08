import Link from "next/link";
import { redirect } from "next/navigation";

import { AuditExportButton } from "@/components/admin/audit-export-button";
import {
  AUDIT_PAGE_SIZE,
  auditFilterParams,
  listAuditFilterOptions,
  parseAuditFilters,
  queryAuditLogs,
  type AuditRow,
} from "@/lib/admin/audit";
import { requireAdmin } from "@/lib/admin/auth";
import { humanize, ukDateTime } from "@/lib/admin/format";
import { adminRolesOf } from "@/lib/admin/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { cn } from "@/lib/utils";

const ENTITY_LINKS: Record<string, (id: string) => string> = {
  action_item: () => "/admin/action-centre",
  admin: () => "/admin/team",
  admin_invitation: () => "/admin/team",
  approval_request: () => "/admin/approvals",
  booking: (id) => `/admin/booking/${id}`,
  cleaner: (id) => `/admin/cleaners/${id}`,
  profile: (id) => `/admin/customer/${id}`,
};

const selectClass =
  "h-10 rounded-lg border border-input bg-white px-2.5 text-sm text-[#1c133b] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#6a45b8]/40";
const inputClass =
  "h-10 rounded-lg border border-input bg-white px-3 text-sm text-[#1c133b] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#6a45b8]/40";

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const auth = await requireAdmin();
  if (!auth) redirect("/admin/login");
  // The audit trail is evidence: finance and management only (ADM-25.02).
  const roles = adminRolesOf(auth.profile);
  if (!roles.includes("finance") && !roles.includes("management")) {
    redirect("/admin/dashboard");
  }

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (typeof value === "string") params.set(key, value);
  }
  const filters = parseAuditFilters(params);
  const page = Math.max(1, Number(params.get("page") ?? "1") || 1);

  const admin = createAdminClient();
  const [{ count, rows }, options, { data: admins }] = await Promise.all([
    queryAuditLogs(filters, {
      limit: AUDIT_PAGE_SIZE,
      offset: (page - 1) * AUDIT_PAGE_SIZE,
    }),
    listAuditFilterOptions(),
    admin
      .from("profiles")
      .select("id, full_name, email")
      .eq("role", "admin")
      .order("full_name", { ascending: true }),
  ]);

  const totalPages = Math.max(1, Math.ceil(count / AUDIT_PAGE_SIZE));
  const filterQuery = auditFilterParams(filters).toString();
  const pageHref = (target: number) => {
    const next = new URLSearchParams(filterQuery);
    if (target > 1) next.set("page", String(target));
    const query = next.toString();
    return query ? `/admin/audit?${query}` : "/admin/audit";
  };
  const from = count === 0 ? 0 : (page - 1) * AUDIT_PAGE_SIZE + 1;
  const to = Math.min(count, page * AUDIT_PAGE_SIZE);

  return (
    <div className="space-y-6">
      <form
        action="/admin/audit"
        className="rounded-[1.5rem] border border-[#e8e0f4] bg-white p-4 shadow-[0_12px_28px_rgba(49,44,121,0.04)] sm:p-5"
        method="get"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <label className="block text-xs font-medium text-[#5a5470]">
            Action
            <select className={cn(selectClass, "mt-1 w-full")} defaultValue={filters.action ?? ""} name="action">
              <option value="">All actions</option>
              {options.actions.map((action) => (
                <option key={action} value={action}>
                  {humanize(action)}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-[#5a5470]">
            Who
            <select className={cn(selectClass, "mt-1 w-full")} defaultValue={filters.actorId ?? ""} name="actor">
              <option value="">Everyone</option>
              <option value="system">System (automated)</option>
              {(admins ?? []).map((member) => (
                <option key={member.id} value={member.id}>
                  {member.full_name ?? member.email}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-[#5a5470]">
            Area
            <select className={cn(selectClass, "mt-1 w-full")} defaultValue={filters.entityType ?? ""} name="entity_type">
              <option value="">All areas</option>
              {options.entityTypes.map((type) => (
                <option key={type} value={type}>
                  {humanize(type)}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-[#5a5470]">
            Source
            <select className={cn(selectClass, "mt-1 w-full")} defaultValue={filters.source ?? ""} name="source">
              <option value="">Any source</option>
              <option value="ui">Portal (UI)</option>
              <option value="api">API</option>
              <option value="cron">Scheduled job</option>
              <option value="system">System</option>
              <option value="legacy">Legacy (pre-hardening)</option>
            </select>
          </label>
          <label className="block text-xs font-medium text-[#5a5470]">
            Result
            <select className={cn(selectClass, "mt-1 w-full")} defaultValue={filters.result ?? ""} name="result">
              <option value="">Any result</option>
              <option value="success">Succeeded</option>
              <option value="failed">Failed</option>
            </select>
          </label>
          <label className="block text-xs font-medium text-[#5a5470]">
            From
            <input className={cn(inputClass, "mt-1 w-full")} defaultValue={filters.from?.slice(0, 10) ?? ""} name="from" type="date" />
          </label>
          <label className="block text-xs font-medium text-[#5a5470]">
            To
            <input className={cn(inputClass, "mt-1 w-full")} defaultValue={filters.to?.slice(0, 10) ?? ""} name="to" type="date" />
          </label>
          <label className="col-span-2 block text-xs font-medium text-[#5a5470] lg:col-span-1">
            Record ID (booking, customer…)
            <input
              className={cn(inputClass, "mt-1 w-full")}
              defaultValue={filters.entityId ?? ""}
              name="entity"
              placeholder="Paste an ID"
            />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            className="inline-flex h-10 items-center rounded-full bg-[#3d2c8d] px-5 text-sm font-medium text-white transition hover:bg-[#322472]"
            type="submit"
          >
            Apply filters
          </button>
          <Link className="text-sm font-medium text-[#6a45b8] hover:underline" href="/admin/audit">
            Clear
          </Link>
          <div className="ml-auto">
            <AuditExportButton query={filterQuery} />
          </div>
        </div>
      </form>

      <section className="rounded-[1.5rem] border border-[#e8e0f4] bg-white p-4 shadow-[0_12px_28px_rgba(49,44,121,0.04)] sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[#5a5470]">
            {count === 0
              ? "No entries match these filters."
              : `Showing ${from}–${to} of ${count.toLocaleString("en-GB")} entries`}
          </p>
          <div className="flex items-center gap-3 text-sm">
            {page > 1 ? (
              <Link className="font-medium text-[#6a45b8] hover:underline" href={pageHref(page - 1)}>
                ← Newer
              </Link>
            ) : null}
            <span className="text-[#5a5470]">
              Page {page} of {totalPages}
            </span>
            {page < totalPages ? (
              <Link className="font-medium text-[#6a45b8] hover:underline" href={pageHref(page + 1)}>
                Older →
              </Link>
            ) : null}
          </div>
        </div>

        <ul className="mt-4 divide-y divide-border">
          {rows.map((row) => (
            <AuditEntry key={row.id} row={row} />
          ))}
          {!rows.length ? (
            <li className="py-8 text-center text-sm text-muted-foreground">
              Nothing here — try widening the dates or clearing a filter.
            </li>
          ) : null}
        </ul>
      </section>
    </div>
  );
}

function AuditEntry({ row }: { row: AuditRow }) {
  const link = row.entity_id ? ENTITY_LINKS[row.entity_type] : undefined;
  const metadataEntries = Object.entries(row.metadata ?? {}).filter(
    ([, value]) => value !== null && value !== undefined && value !== "",
  );
  return (
    <li className="py-3.5 first:pt-1 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="text-sm font-medium text-[#1c133b]">{humanize(row.action)}</span>
        {row.result === "failed" ? (
          <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">Failed</span>
        ) : null}
        <span className="rounded-full bg-[#f3f0fa] px-2 py-0.5 text-xs font-medium text-[#5a5470]">
          {row.source === "legacy" ? "Legacy" : humanize(row.source)}
        </span>
        <span className="text-xs text-muted-foreground">{ukDateTime(row.created_at)}</span>
      </div>
      <p className="mt-1 text-sm text-[#5a5470]">
        {row.actorName ?? (row.admin_id ? "Admin" : "System")}
        {row.actorEmail ? ` · ${row.actorEmail}` : ""}
        {" · "}
        {link && row.entity_id ? (
          <Link className="font-medium text-[#6a45b8] hover:underline" href={link(row.entity_id)}>
            {humanize(row.entity_type)}
          </Link>
        ) : (
          humanize(row.entity_type)
        )}
        {row.approval_request_id ? (
          <>
            {" · "}
            <Link className="font-medium text-[#6a45b8] hover:underline" href="/admin/approvals">
              View approval
            </Link>
          </>
        ) : null}
      </p>
      {row.reason ? <p className="mt-1 text-sm text-[#1c133b]">“{row.reason}”</p> : null}
      {metadataEntries.length ? (
        <details className="mt-1.5">
          <summary className="cursor-pointer text-xs font-medium text-[#6a45b8]">Details</summary>
          <dl className="mt-2 grid gap-1.5 rounded-xl bg-[#fbf9ff] p-3 text-xs sm:grid-cols-2">
            {metadataEntries.map(([key, value]) => (
              <div className="flex gap-2" key={key}>
                <dt className="shrink-0 font-medium text-[#5a5470]">{humanize(key)}:</dt>
                <dd className="min-w-0 break-words text-[#1c133b]">
                  {typeof value === "object" ? JSON.stringify(value) : String(value)}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      ) : null}
    </li>
  );
}
