import {
  AlertTriangle,
  Banknote,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  FileWarning,
  Inbox,
  MailWarning,
  Scale,
  UserSearch,
  UserX,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ActionItemControls } from "@/components/admin/action-item-controls";
import { maybeRunActionItemSweep } from "@/lib/admin/action-items";
import { requireAdmin } from "@/lib/admin/auth";
import { ukDateTime } from "@/lib/admin/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TYPE_META: Record<string, { icon: LucideIcon; label: string }> = {
  capture_failed: { icon: Banknote, label: "Payment capture" },
  chargeback_opened: { icon: Scale, label: "Chargeback" },
  checkout_overdue: { icon: CalendarClock, label: "Checkout overdue" },
  cleaner_no_show: { icon: UserX, label: "Cleaner no-show" },
  cron_stale: { icon: CalendarClock, label: "Cron overdue" },
  delivery_failed: { icon: MailWarning, label: "Delivery failed" },
  dispute_opened: { icon: Scale, label: "Dispute" },
  document_expiring: { icon: FileWarning, label: "Document expiring" },
  hold_expired: { icon: CreditCard, label: "Hold expired" },
  hold_expiring: { icon: CreditCard, label: "Hold expiring" },
  integration_degraded: { icon: AlertTriangle, label: "Integration" },
  no_cleaner: { icon: UserSearch, label: "No cleaner" },
  payout_failed: { icon: Wallet, label: "Payout failed" },
  preauth_failed: { icon: CreditCard, label: "Card authorisation" },
};

const TYPE_KEYS = Object.keys(TYPE_META);
const PRIORITY_ORDER: Record<string, number> = { high: 1, normal: 2, urgent: 0 };
const ACTIVE_STATUSES = ["open", "acknowledged", "snoozed"];

function priorityPill(priority: string) {
  if (priority === "urgent")
    return "bg-red-600 text-white";
  if (priority === "high") return "bg-amber-100 text-amber-900";
  return "bg-muted text-muted-foreground";
}

function priorityBar(priority: string) {
  if (priority === "urgent") return "bg-red-500";
  if (priority === "high") return "bg-amber-400";
  return "bg-[#c9c4de]";
}

function priorityIconBg(priority: string) {
  if (priority === "urgent") return "bg-red-50 text-red-600";
  if (priority === "high") return "bg-amber-50 text-amber-600";
  return "bg-[#f3f0fa] text-[#524096]";
}

function relativeDue(dueAt: string, now: number) {
  const diff = new Date(dueAt).getTime() - now;
  const abs = Math.abs(diff);
  const minutes = Math.round(abs / 60000);
  const label =
    minutes < 60
      ? `${Math.max(1, minutes)}m`
      : minutes < 60 * 48
        ? `${Math.round(minutes / 60)}h`
        : `${Math.round(minutes / (60 * 24))}d`;
  return diff < 0 ? `${label} overdue` : `due in ${label}`;
}

function initials(name: string | null | undefined) {
  if (!name) return "?";
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export default async function ActionCentrePage({
  searchParams,
}: {
  searchParams: { status?: string; type?: string };
}) {
  const auth = await requireAdmin();
  if (!auth) redirect("/admin/login");

  // Keep the queue fresh even without an external cron schedule: the
  // sweep reconciles every few minutes at most (ADM-02.01/ADM-25.01).
  await maybeRunActionItemSweep().catch(() => undefined);

  const statusFilter =
    searchParams.status === "resolved" || searchParams.status === "all"
      ? searchParams.status
      : "active";
  const typeFilters = (searchParams.type ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => TYPE_KEYS.includes(value));
  const typeFilter = typeFilters.length === 1 ? typeFilters[0]! : null;

  const admin = createAdminClient();
  let query = admin
    .from("action_items")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(100);
  if (statusFilter === "active") query = query.in("status", ACTIVE_STATUSES);
  if (statusFilter === "resolved")
    query = query.in("status", ["resolved", "dismissed"]);
  if (typeFilters.length === 1) query = query.eq("type", typeFilters[0]!);
  else if (typeFilters.length > 1) query = query.in("type", typeFilters);

  const nowIso = new Date().toISOString();
  const [
    { data: items },
    { data: admins },
    { count: activeCount },
    { count: urgentCount },
    { count: overdueCount },
    { count: resolvedCount },
    { data: activeTypes },
  ] = await Promise.all([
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
    admin
      .from("action_items")
      .select("id", { count: "exact", head: true })
      .in("status", ["open", "acknowledged"])
      .lt("due_at", nowIso),
    admin
      .from("action_items")
      .select("id", { count: "exact", head: true })
      .in("status", ["resolved", "dismissed"]),
    admin
      .from("action_items")
      .select("type")
      .in("status", ACTIVE_STATUSES)
      .limit(1000),
  ]);

  const typeCounts = new Map<string, number>();
  for (const row of activeTypes ?? []) {
    typeCounts.set(row.type, (typeCounts.get(row.type) ?? 0) + 1);
  }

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
  const names = new Map(
    (people ?? []).map((person) => [person.id, person.full_name]),
  );
  const now = Date.now();

  const href = (status: string, type: string | null) =>
    `/admin/action-centre?status=${status}${type ? `&type=${type}` : ""}`;

  const stats = [
    {
      hint: "waiting on a human",
      icon: Inbox,
      label: "Active",
      value: activeCount ?? 0,
    },
    {
      hint: "needs action now",
      icon: AlertTriangle,
      label: "Urgent",
      value: urgentCount ?? 0,
    },
    {
      hint: "past their due time",
      icon: CalendarClock,
      label: "Overdue",
      value: overdueCount ?? 0,
    },
    {
      hint: "closed so far",
      icon: CheckCircle2,
      label: "Resolved",
      value: resolvedCount ?? 0,
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 sm:p-6">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              className="flex min-w-0 flex-col items-start gap-2 rounded-2xl border bg-card p-4 sm:flex-row sm:items-center sm:gap-3"
              key={stat.label}
            >
              <span
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                  stat.label === "Urgent" && stat.value > 0
                    ? "bg-red-50 text-red-600"
                    : stat.label === "Overdue" && stat.value > 0
                      ? "bg-amber-50 text-amber-600"
                      : "bg-[#f3f0fa] text-[#524096]",
                )}
              >
                <Icon className="h-5 w-5" strokeWidth={1.8} />
              </span>
              <div className="min-w-0">
                <p className="text-2xl font-semibold leading-none tracking-tight">
                  {stat.value}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{stat.label}</span>
                  <span className="block sm:inline"><span className="hidden sm:inline"> · </span>{stat.hint}</span>
                </p>
              </div>
            </div>
          );
        })}
      </section>

      <div className="flex flex-col gap-3">
        <div className="inline-flex w-fit rounded-full bg-muted p-1">
          {(
            [
              ["active", "Active"],
              ["resolved", "Resolved"],
              ["all", "All"],
            ] as const
          ).map(([value, label]) => (
            <Link
              className={cn(
                "rounded-full px-4 py-1.5 text-sm font-medium transition-colors",
                statusFilter === value
                  ? "bg-[#241b4d] text-white"
                  : "text-muted-foreground hover:text-foreground",
              )}
              href={href(value, typeFilter)}
              key={value}
            >
              {label}
            </Link>
          ))}
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          <Link
            className={cn(
              "whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
              !typeFilter
                ? "bg-[#241b4d] text-white"
                : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
            )}
            href={href(statusFilter, null)}
          >
            All types
          </Link>
          {TYPE_KEYS.map((type) => (
            <Link
              className={cn(
                "whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                typeFilter === type
                  ? "bg-[#241b4d] text-white"
                  : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
              )}
              href={href(statusFilter, type)}
              key={type}
            >
              {TYPE_META[type].label}
              {typeCounts.get(type) ? (
                <span className="ml-1.5 font-semibold">
                  {typeCounts.get(type)}
                </span>
              ) : null}
            </Link>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        {rows.map((item) => {
          const meta = TYPE_META[item.type] ?? {
            icon: Inbox,
            label: item.type,
          };
          const TypeIcon = meta.icon;
          const isActive = ACTIVE_STATUSES.includes(item.status);
          const overdue =
            isActive && item.due_at && new Date(item.due_at).getTime() < now;
          const ownerName = item.owner_id
            ? (names.get(item.owner_id) ?? null)
            : null;
          return (
            <article
              className={cn(
                "relative overflow-hidden rounded-2xl border bg-card",
                !isActive && "bg-muted/30",
              )}
              key={item.id}
            >
              <span
                className={cn(
                  "absolute inset-y-0 left-0 w-1",
                  priorityBar(item.priority),
                )}
              />
              <div className="p-4 pl-6 sm:p-5 sm:pl-7">
                <div className="flex items-start gap-3">
                  <span
                    className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                      priorityIconBg(item.priority),
                    )}
                  >
                    <TypeIcon className="h-5 w-5" strokeWidth={1.8} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-semibold leading-snug">{item.title}</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {meta.label} · first seen {ukDateTime(item.first_seen_at)}
                      {item.occurrence_count > 1
                        ? ` · seen ${item.occurrence_count} times`
                        : ""}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold capitalize",
                      priorityPill(item.priority),
                    )}
                  >
                    {item.priority}
                  </span>
                </div>

                {item.detail ? (
                  <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                    {item.detail}
                  </p>
                ) : null}

                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {item.due_at ? (
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium",
                        overdue
                          ? "bg-red-50 text-red-700"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      {relativeDue(item.due_at, now)} · {ukDateTime(item.due_at)}
                    </span>
                  ) : null}
                  {item.status === "acknowledged" ? (
                    <span className="rounded-full bg-[#f3f0fa] px-2 py-1 text-xs font-medium text-[#5a5470]">
                      Acknowledged
                    </span>
                  ) : null}
                  {item.status === "snoozed" ? (
                    <span className="rounded-full bg-[#f3f0fa] px-2 py-1 text-xs font-medium text-[#5a5470]">
                      Snoozed until{" "}
                      {item.snoozed_until
                        ? ukDateTime(item.snoozed_until)
                        : "later"}
                    </span>
                  ) : null}
                  {!isActive ? (
                    <span className="rounded-full bg-emerald-50 px-2 py-1 text-xs font-medium capitalize text-emerald-700">
                      {item.status}
                    </span>
                  ) : null}
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#524096] text-[9px] font-bold text-white">
                      {initials(ownerName)}
                    </span>
                    {ownerName ?? "Unassigned"}
                  </span>
                  {item.customer_id ? (
                    <span className="rounded-full bg-muted px-2 py-1 text-xs text-muted-foreground">
                      Customer · {names.get(item.customer_id) ?? "Unknown"}
                    </span>
                  ) : null}
                  {item.cleaner_id ? (
                    <span className="rounded-full bg-muted px-2 py-1 text-xs text-muted-foreground">
                      Cleaner · {names.get(item.cleaner_id) ?? "Unknown"}
                    </span>
                  ) : null}
                </div>

                {!isActive && item.resolution ? (
                  <div className="mt-3 rounded-xl bg-card p-3 text-sm ring-1 ring-border">
                    {item.resolution}
                    {item.resolved_at ? (
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {item.status === "dismissed" ? "Dismissed" : "Resolved"}
                        {item.resolved_by
                          ? ` by ${names.get(item.resolved_by) ?? "a teammate"}`
                          : " automatically"} · {ukDateTime(item.resolved_at)}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3">
                  {item.booking_id ? (
                    <Link
                      className="rounded-full px-3 py-1.5 text-xs font-semibold text-[#524096] ring-1 ring-[#d8d2ee] transition-colors hover:bg-[#f3f0fa]"
                      href={`/admin/booking/${item.booking_id}`}
                    >
                      View booking
                    </Link>
                  ) : null}
                  {item.customer_id ? (
                    <Link
                      className="rounded-full px-3 py-1.5 text-xs font-semibold text-[#524096] ring-1 ring-[#d8d2ee] transition-colors hover:bg-[#f3f0fa]"
                      href={`/admin/customer/${item.customer_id}`}
                    >
                      Customer
                    </Link>
                  ) : null}
                  {item.cleaner_id ? (
                    <Link
                      className="rounded-full px-3 py-1.5 text-xs font-semibold text-[#524096] ring-1 ring-[#d8d2ee] transition-colors hover:bg-[#f3f0fa]"
                      href={`/admin/cleaner/${item.cleaner_id}`}
                    >
                      Cleaner
                    </Link>
                  ) : null}
                  {isActive ? (
                    <div className="ml-auto">
                      <ActionItemControls
                        admins={admins ?? []}
                        itemId={item.id}
                        ownerId={item.owner_id}
                        status={item.status}
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            </article>
          );
        })}
        {!rows.length ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-10 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#f3f0fa] text-[#524096]">
              <Inbox className="h-6 w-6" strokeWidth={1.6} />
            </span>
            <p className="font-medium">
              {statusFilter === "active"
                ? "All clear — nothing needs attention"
                : "Nothing here yet"}
            </p>
            <p className="max-w-sm text-sm text-muted-foreground">
              {statusFilter === "active"
                ? "New problems appear here automatically as payments, payouts, matching, documents and disputes need a human."
                : "Items will appear here once they have been worked."}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
