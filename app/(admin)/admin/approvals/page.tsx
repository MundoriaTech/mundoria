import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ApprovalActions } from "@/components/admin/approval-actions";
import {
  describeRequest,
  listApprovalRequests,
  type ApprovalRequest,
} from "@/lib/admin/approvals";
import { ukDate } from "@/lib/admin/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerClient } from "@/lib/supabase/server";
import { adminRolesOf } from "@/types/auth";

export const dynamic = "force-dynamic";

const STATUS_STYLES: Record<string, string> = {
  approved: "bg-sky-50 text-sky-700",
  executed: "bg-emerald-50 text-emerald-700",
  execution_failed: "bg-red-50 text-red-700",
  expired: "bg-muted text-muted-foreground",
  pending: "bg-amber-50 text-amber-800",
  rejected: "bg-red-50 text-red-700",
};

function when(iso: string) {
  const date = new Date(iso);
  return `${ukDate(iso)} ${date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  })}`;
}

function BookingLink({ request }: { request: ApprovalRequest }) {
  if (request.entity_type !== "booking" || !request.entity_id) return null;
  return (
    <Link
      className="font-medium text-primary hover:underline"
      href={`/admin/booking/${request.entity_id}`}
    >
      Open the booking
    </Link>
  );
}

/** Two-person approvals queue (ADM-24): finance and management only. */
export default async function AdminApprovalsPage() {
  const session = createServerClient();
  const {
    data: { user },
  } = await session.auth.getUser();
  if (!user) redirect("/admin/login");

  const admin = createAdminClient();
  const { data: me } = await admin
    .from("profiles")
    .select("id, role, admin_role, admin_roles")
    .eq("id", user.id)
    .single();
  if (!me || me.role !== "admin") redirect("/admin/login");
  const roles = adminRolesOf(me);
  if (!roles.includes("management") && !roles.includes("finance")) notFound();

  const { pending, recent } = await listApprovalRequests();
  const peopleIds = Array.from(
    new Set(
      [...pending, ...recent]
        .flatMap((request) => [request.requested_by, request.decided_by])
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const { data: people } = peopleIds.length
    ? await admin.from("profiles").select("id, full_name, email").in("id", peopleIds)
    : { data: [] };
  const nameOf = (id: string | null) =>
    (people ?? []).find((person) => person.id === id)?.full_name ?? "Unknown admin";

  const card =
    "rounded-[1.25rem] border border-[#EDEAF5] bg-white p-4 shadow-[0_4px_12px_rgba(82,64,150,0.05)] sm:p-5";

  return (
    <div className="min-w-0 space-y-5">
      <p className="max-w-2xl text-sm leading-6 text-[#5a5470] sm:text-base">
        Actions over their limit wait here for a second admin. Whoever asked
        can never approve their own request, approving runs the action
        straight away, and requests expire after 72 hours.
      </p>

      <section className={card}>
        <h2 className="font-semibold text-[#1E1848]">
          Waiting for a decision ({pending.length})
        </h2>
        <div className="mt-4 space-y-3">
          {pending.map((request) => (
            <div
              className="flex flex-col gap-3 rounded-xl border border-border p-4 sm:flex-row sm:items-start sm:justify-between"
              key={request.id}
            >
              <div className="min-w-0 space-y-1">
                <p className="font-medium text-foreground">{describeRequest(request)}</p>
                <p className="text-sm text-muted-foreground">
                  Asked by {nameOf(request.requested_by)} · {when(request.created_at)} ·
                  expires {when(request.expires_at)}
                </p>
                <p className="text-sm italic text-[#5a5470]">“{request.reason}”</p>
                <BookingLink request={request} />
                {request.requested_by === user.id ? (
                  <p className="text-xs font-medium text-amber-800">
                    Your request — another admin has to decide it.
                  </p>
                ) : null}
              </div>
              {request.requested_by !== user.id ? (
                <ApprovalActions
                  requestId={request.id}
                  summary={describeRequest(request)}
                />
              ) : null}
            </div>
          ))}
          {!pending.length ? (
            <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
              Nothing is waiting. Requests over their limit will appear here.
            </p>
          ) : null}
        </div>
      </section>

      <section className={card}>
        <h2 className="font-semibold text-[#1E1848]">Recent decisions</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-[0.1em] text-[#6f6a82]">
                <th className="pb-2 font-medium">Request</th>
                <th className="pb-2 font-medium">Status</th>
                <th className="pb-2 font-medium">Asked by</th>
                <th className="pb-2 font-medium">Decided by</th>
                <th className="pb-2 font-medium">When</th>
                <th className="pb-2 font-medium">Booking</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((request) => (
                <tr className="border-t align-top" key={request.id}>
                  <td className="py-2 pr-3">
                    {describeRequest(request)}
                    {request.decision_reason ? (
                      <span className="block text-xs text-muted-foreground">
                        “{request.decision_reason}”
                      </span>
                    ) : null}
                    {request.execution_error ? (
                      <span className="block text-xs text-red-700">
                        {request.execution_error}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 pr-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        STATUS_STYLES[request.status] ?? STATUS_STYLES.expired
                      }`}
                    >
                      {request.status.replaceAll("_", " ")}
                    </span>
                  </td>
                  <td className="py-2 pr-3">{nameOf(request.requested_by)}</td>
                  <td className="py-2 pr-3">
                    {request.decided_by ? nameOf(request.decided_by) : "—"}
                  </td>
                  <td className="py-2 pr-3">
                    {request.decided_at ? when(request.decided_at) : when(request.created_at)}
                  </td>
                  <td className="py-2">
                    <BookingLink request={request} />
                  </td>
                </tr>
              ))}
              {!recent.length ? (
                <tr>
                  <td className="py-6 text-center text-muted-foreground" colSpan={6}>
                    No decisions yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
