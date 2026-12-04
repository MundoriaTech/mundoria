import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Audit trail search and export (ADM-25.02). The page and the CSV export
 * share these filters so what you see is exactly what you can download;
 * exports above BULK_EXPORT_ROWS need an approved audit_export request
 * (ADM-24.02 sensitive exports).
 */

export const BULK_EXPORT_ROWS = 500;
export const EXPORT_ROW_CAP = 25000;
export const AUDIT_PAGE_SIZE = 50;

export type AuditFilters = {
  action: string | null;
  actorId: string | null;
  entityId: string | null;
  entityType: string | null;
  from: string | null;
  result: string | null;
  source: string | null;
  to: string | null;
};

export const EMPTY_AUDIT_FILTERS: AuditFilters = {
  action: null,
  actorId: null,
  entityId: null,
  entityType: null,
  from: null,
  result: null,
  source: null,
  to: null,
};

const UUID_LIKE = /^[0-9a-f-]{36}$/i;

export function parseAuditFilters(params: URLSearchParams): AuditFilters {
  const get = (key: string) => {
    const value = params.get(key)?.trim();
    return value ? value : null;
  };
  const date = (key: string) => {
    const value = get(key);
    if (!value) return null;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  };
  return {
    action: get("action"),
    actorId: get("actor"),
    entityId: get("entity"),
    entityType: get("entity_type"),
    from: date("from"),
    result: get("result"),
    source: get("source"),
    to: date("to"),
  };
}

/** Canonical key so an approval matches exactly one filter set. */
export function auditFiltersKey(filters: AuditFilters): string {
  return JSON.stringify({
    action: filters.action ?? "",
    actorId: filters.actorId ?? "",
    entityId: filters.entityId ?? "",
    entityType: filters.entityType ?? "",
    from: filters.from ?? "",
    result: filters.result ?? "",
    source: filters.source ?? "",
    to: filters.to ?? "",
  });
}

export function auditFilterParams(filters: AuditFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.action) params.set("action", filters.action);
  if (filters.actorId) params.set("actor", filters.actorId);
  if (filters.entityId) params.set("entity", filters.entityId);
  if (filters.entityType) params.set("entity_type", filters.entityType);
  if (filters.from) params.set("from", filters.from.slice(0, 10));
  if (filters.result) params.set("result", filters.result);
  if (filters.source) params.set("source", filters.source);
  if (filters.to) params.set("to", filters.to.slice(0, 10));
  return params;
}

export type AuditRow = {
  action: string;
  actorEmail: string | null;
  actorName: string | null;
  admin_id: string | null;
  approval_request_id: string | null;
  created_at: string;
  entity_id: string | null;
  entity_type: string;
  id: string;
  metadata: Record<string, unknown>;
  reason: string | null;
  result: string;
  source: string;
};

// The Supabase query builder's generics don't compose through a helper,
// so this works on the structural shape every filtered query shares.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyFilters(query: any, filters: AuditFilters) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q: any = query;
  if (filters.action) q = q.eq("action", filters.action);
  if (filters.actorId === "system") q = q.is("admin_id", null);
  else if (filters.actorId) q = q.eq("admin_id", filters.actorId);
  if (filters.entityType) q = q.eq("entity_type", filters.entityType);
  if (filters.entityId && UUID_LIKE.test(filters.entityId)) {
    q = q.eq("entity_id", filters.entityId);
  }
  if (filters.source) q = q.eq("source", filters.source);
  if (filters.result) q = q.eq("result", filters.result);
  if (filters.from) q = q.gte("created_at", filters.from);
  if (filters.to) {
    // The "to" date is inclusive: cover the whole day.
    const to = new Date(filters.to);
    to.setUTCDate(to.getUTCDate() + 1);
    q = q.lt("created_at", to.toISOString());
  }
  return q;
}

async function withActors(rows: Array<Record<string, unknown>>): Promise<AuditRow[]> {
  const admin = createAdminClient();
  const actorIds = Array.from(
    new Set(rows.map((row) => row.admin_id).filter(Boolean)),
  ) as string[];
  const actors = new Map<string, { email: string | null; name: string | null }>();
  if (actorIds.length) {
    const { data } = await admin
      .from("profiles")
      .select("id, full_name, email")
      .in("id", actorIds);
    for (const profile of data ?? []) {
      actors.set(profile.id as string, {
        email: (profile.email as string | null) ?? null,
        name: (profile.full_name as string | null) ?? null,
      });
    }
  }
  return rows.map((row) => ({
    ...(row as unknown as AuditRow),
    actorEmail: row.admin_id ? (actors.get(row.admin_id as string)?.email ?? null) : null,
    actorName: row.admin_id ? (actors.get(row.admin_id as string)?.name ?? null) : null,
  }));
}

const ROW_SELECT =
  "id, admin_id, entity_type, entity_id, action, reason, metadata, source, result, approval_request_id, created_at";

export async function queryAuditLogs(
  filters: AuditFilters,
  { limit, offset }: { limit: number; offset: number },
): Promise<{ count: number; rows: AuditRow[] }> {
  const admin = createAdminClient();
  const base = admin.from("admin_action_logs").select(ROW_SELECT, { count: "exact" });
  const { data, count, error } = await applyFilters(base, filters)
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw new Error(error.message);
  return { count: count ?? 0, rows: await withActors((data ?? []) as Array<Record<string, unknown>>) };
}

export async function countAuditLogs(filters: AuditFilters): Promise<number> {
  const admin = createAdminClient();
  const base = admin
    .from("admin_action_logs")
    .select("id", { count: "exact", head: true });
  const { count, error } = await applyFilters(base, filters);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function listAuditFilterOptions(): Promise<{
  actions: string[];
  entityTypes: string[];
}> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("admin_action_logs")
    .select("action, entity_type")
    .order("created_at", { ascending: false })
    .limit(2000);
  const actions = new Set<string>();
  const entityTypes = new Set<string>();
  for (const row of data ?? []) {
    actions.add(row.action as string);
    entityTypes.add(row.entity_type as string);
  }
  return {
    actions: Array.from(actions).sort(),
    entityTypes: Array.from(entityTypes).sort(),
  };
}

function csvCell(value: unknown): string {
  const text = value == null ? "" : String(value);
  return `"${text.replaceAll('"', '""')}"`;
}

/** Money actions carry amounts in metadata; surface the common ones. */
function amountOf(metadata: Record<string, unknown>): string {
  for (const key of ["amountPence", "amount", "newTotalPence"]) {
    if (typeof metadata[key] === "number") {
      return (metadata[key] / 100).toFixed(2);
    }
  }
  return "";
}

export function auditRowsToCsv(rows: AuditRow[]): string {
  const header = [
    "created_at",
    "actor",
    "actor_email",
    "action",
    "entity_type",
    "entity_id",
    "source",
    "result",
    "amount_gbp",
    "approval_request_id",
    "reason",
    "metadata",
  ];
  const lines = rows.map((row) =>
    [
      row.created_at,
      row.actorName ?? (row.admin_id ? row.admin_id : "System"),
      row.actorEmail ?? "",
      row.action,
      row.entity_type,
      row.entity_id ?? "",
      row.source,
      row.result,
      amountOf(row.metadata ?? {}),
      row.approval_request_id ?? "",
      row.reason ?? "",
      JSON.stringify(row.metadata ?? {}),
    ]
      .map(csvCell)
      .join(","),
  );
  return [header.join(","), ...lines].join("\n");
}
