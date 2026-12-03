import Link from "next/link";
import { redirect } from "next/navigation";

import { ActionItemControls } from "@/components/admin/action-item-controls";
import { requireAdmin } from "@/lib/admin/auth";
import { ukDateTime } from "@/lib/admin/format";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const TYPE_LABELS: Record<string, string> = {
  capture_failed: "Payment capture",
  cleaner_no_show: "Cleaner no-show",
  dispute_opened: "Dispute",
  document_expiring: "Document expiring",
  no_cleaner: "No cleaner",
  payout_failed: "Payout failed",
  preauth_failed: "Card authorisation",
};

const TYPE_KEYS = Object.keys(TYPE_LABELS);
const PRIORITY_ORDER: Record<string, number> = { high: 1, normal: 2, urgent: 0 };
const ACTIVE_STATUSES = ["open", "acknowledged", "snoozed"];

function priorityClass(priority: string) {
  if (priority === "urgent") return "bg-red-50 text-red-700";
  if (priority === "high") return "bg-amber-50 text-amber-800";
  return "bg-muted text-muted-foreground";
}

function chipClass(active: boolean) {
  return active
    ? "rounded-full bg-[#241b4d] px-3 py-1 text-xs font-medium text-white"
    : "rounded-full bg-muted px-3 py-1 text-xs font-medium text-foreground hover:bg-[#eceaf4]";
}

export default async function ActionCentrePage({
  searchParams,
}: {
  searchParams: { status?: string; type?: string };
}) {
  const auth = await requireAdmin();
  if (!auth) redirect("/admin/login");

  const statusFilter =
    searchParams.status === "resolved" || searchParams.status === "all"
      ? searchParams.status
      : "active";
  const typeFilter =
    searchParams.type && TYPE_KEYS.includes(searchParams.type)
      ? searchParams.type
      : null;

  const admin = createAdminClient();
  let query = admin
    .from("action_items")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(100);
  if (statusFilter === "active") query = query.in("status", ACTIVE_STATUSES);
  if (statusFilter === "resolved") query = query.in("status", ["resolved", "dismissed"]);
  if (typeFilter) query = query.eq("type", typeFilter);

  const [{ data: items }, { data: admins }, { count: activeCount }, { count: urgentCount }] =
    await Promise.all([
      query,
      admin
        .from("profiles")
        .select("id, full_name")
        .eq("role", "admin")
        .order("full_name"),
      admin
        .from("action_items")
        .select("id", { count: "exact", head: true })
        .in("status", ["open", "acknowledged"]),
      admin
        .from("action_items")
        .select("id", { count: "exact", head: true })
        .eq("priority", "urgent")
        .in("status", ["open", "acknowledged"]),
    ]);

  const rows = [...(items ?? [])].sort((a, b) => {
    const priorityDelta =
      (PRIORITY_ORDER[a.priority] ?? 3) - (PRIORITY_ORDER[b.priority] ?? 3);
    if (priorityDelta) return priorityDelta;
    const dueA = a.due_at ? new Date(a.due_at).getTime() : Number.MAX_SAFE_INTEGER;
    const dueB = b.due_at ? new Date(b.due_at).getTime() : Number.MAX_SAFE_INTEGER;
    if (dueA !== dueB) return dueA - dueB;
    return String(b.created_at).localeCompare(String(a.created_at));
  });

  const peopleIds = Array.from(
    new Set(
      rows
        .flatMap((item) => [
          item.customer_id,
          item.cleaner_id,
          item.owner_id,
          item.resolved_by,
        ])
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const { data: people } = peopleIds.length
    ? await admin.from("profiles").select("id, full_name").in("id", peopleIds)
    : { data: [] };
  const names = new Map((people ?? []).map((person) => [person.id, person.full_name]));
  const now = Date.now();

  const href = (status: string, type: string | null) =>
    `/admin/action-centre?status=${status}${type ? `&type=${type}` : ""}`;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 sm:p-6">
      <header>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
          Action centre
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Everything that needs a human, in one queue.{" "}
          <b className="text-foreground">{activeCount ?? 0}</b> active
          {urgentCount ? (
            <>
              {" "}
              · <b className="text-red-700">{urgentCount} urgent</b>
            </>
          ) : null}
          . Items clear themselves when the underlying problem goes away.
        </p>
      </header>

      <div className="flex flex-wrap gap-1.5">
        <Link className={chipClass(statusFilter === "active")} href={href("active", typeFilter)}>
          Active
        </Link>
        <Link className={chipClass(statusFilter === "resolved")} href={href("resolved", typeFilter)}>
          Resolved
        </Link>
        <Link className={chipClass(statusFilter === "all")} href={href("all", typeFilter)}>
          All
        </Link>
        <span className="mx-1 hidden h-6 w-px bg-border sm:block" />
        <Link className={chipClass(!typeFilter)} href={href(statusFilter, null)}>
          All types
        </Link>
        {TYPE_KEYS.map((type) => (
          <Link
            className={chipClass(typeFilter === type)}
            href={href(statusFilter, type)}
            key={type}
          >
            {TYPE_LABELS[type]}
          </Link>
        ))}
      </div>

      <div className="flex flex-col gap-3">
        {rows.map((item) => {
          const isActive = ACTIVE_STATUSES.includes(item.status);
          const overdue =
            isActive && item.due_at && new Date(item.due_at).getTime() < now;
          return (
            <article className="rounded-xl border bg-card p-4 sm:p-5" key={item.id}>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${priorityClass(item.priority)}`}
                >
                  {item.priority}
                </span>
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {TYPE_LABELS[item.type] ?? item.type}
                </span>
                {item.status === "acknowledged" ? (
                  <span className="rounded-full bg-[#f3f0fa] px-2 py-0.5 text-xs font-medium text-[#5a5470]">
                    Acknowledged
                  </span>
                ) : null}
                {item.status === "snoozed" ? (
                  <span className="rounded-full bg-[#f3f0fa] px-2 py-0.5 text-xs font-medium text-[#5a5470]">
                    Snoozed until {item.snoozed_until ? ukDateTime(item.snoozed_until) : "later"}
                  </span>
                ) : null}
                {!isActive ? (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium capitalize text-emerald-700">
                    {item.status}
                  </span>
                ) : null}
                {item.occurrence_count > 1 ? (
                  <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                    Seen {item.occurrence_count}×
                  </span>
                ) : null}
              </div>

              <h2 className="mt-2 font-semibold">{item.title}</h2>
              {item.detail ? (
                <p className="mt-1 text-sm text-muted-foreground">{item.detail}</p>
              ) : null}

              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {item.due_at ? (
                  <span className={overdue ? "font-semibold text-red-700" : undefined}>
                    Due {ukDateTime(item.due_at)}
                    {overdue ? " — overdue" : ""}
                  </span>
                ) : null}
                <span>First seen {ukDateTime(item.first_seen_at)}</span>
                <span>
                  Owner:{" "}
                  {item.owner_id
                    ? (names.get(item.owner_id) ?? "Unknown")
                    : "Unassigned"}
                </span>
                {item.customer_id ? (
                  <span>Customer: {names.get(item.customer_id) ?? "Unknown"}</span>
                ) : null}
                {item.cleaner_id ? (
                  <span>Cleaner: {names.get(item.cleaner_id) ?? "Unknown"}</span>
                ) : null}
              </div>

              {!isActive && item.resolution ? (
                <p className="mt-2 rounded-lg bg-muted/60 p-3 text-sm">
                  {item.resolution}
                  {item.resolved_at ? (
                    <span className="block text-xs text-muted-foreground">
                      {item.status === "dismissed" ? "Dismissed" : "Resolved"}
                      {item.resolved_by
                        ? ` by ${names.get(item.resolved_by) ?? "a teammate"}`
                        : " automatically"} · {ukDateTime(item.resolved_at)}
                    </span>
                  ) : null}
                </p>
              ) : null}

              <div className="mt-3 flex flex-wrap gap-3 text-sm">
                {item.booking_id ? (
                  <Link className="font-medium text-[#524096] hover:underline" href={`/admin/booking/${item.booking_id}`}>
                    View booking
                  </Link>
                ) : null}
                {item.customer_id ? (
                  <Link className="font-medium text-[#524096] hover:underline" href={`/admin/customer/${item.customer_id}`}>
                    Customer
                  </Link>
                ) : null}
                {item.cleaner_id ? (
                  <Link className="font-medium text-[#524096] hover:underline" href={`/admin/cleaner/${item.cleaner_id}`}>
                    Cleaner
                  </Link>
                ) : null}
              </div>

              {isActive ? (
                <ActionItemControls
                  admins={admins ?? []}
                  itemId={item.id}
                  ownerId={item.owner_id}
                  status={item.status}
                />
              ) : null}
            </article>
          );
        })}
        {!rows.length ? (
          <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            {statusFilter === "active"
              ? "Nothing needs attention right now. New problems appear here automatically."
              : "Nothing here yet."}
          </p>
        ) : null}
      </div>
    </div>
  );
}
