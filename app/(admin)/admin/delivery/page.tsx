import Link from "next/link";

import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { ukDateTime } from "@/lib/admin/format";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const FAILURE_STATUSES = ["failed", "bounced", "complained"] as const;

type DeliveryRow = {
  booking_id: string | null;
  channel: string;
  created_at: string;
  error: string | null;
  id: string;
  recipient_email: string | null;
  recipient_phone: string | null;
  status: string;
  subject: string | null;
  template: string;
  user_id: string | null;
  user: { email: string | null; full_name: string | null } | null;
};

export default async function AdminDeliveryPage({
  searchParams,
}: {
  searchParams: { channel?: string };
}) {
  const channel =
    searchParams.channel === "email" ||
    searchParams.channel === "sms" ||
    searchParams.channel === "push"
      ? searchParams.channel
      : "all";

  const { data } = await fetchAllRows((from, to) => {
    let query = createAdminClient()
      .from("email_log")
      .select(
        "id,channel,template,subject,status,error,created_at,booking_id,user_id,recipient_email,recipient_phone,user:profiles!email_log_user_id_fkey(full_name,email)",
      )
      .in("status", [...FAILURE_STATUSES])
      .order("created_at", { ascending: false })
      .range(from, to);
    if (channel !== "all") query = query.eq("channel", channel);
    return query;
  });

  const rows = ((data ?? []) as unknown as DeliveryRow[]).map((row) => ({
    ...row,
    user: Array.isArray(row.user) ? row.user[0] ?? null : row.user,
  }));

  const filters = [
    { href: "/admin/delivery", label: "All channels", value: "all" },
    { href: "/admin/delivery?channel=email", label: "Email", value: "email" },
    { href: "/admin/delivery?channel=sms", label: "SMS", value: "sms" },
    { href: "/admin/delivery?channel=push", label: "Push", value: "push" },
  ];

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap gap-2">
        {filters.map((filter) => (
          <Link
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
              channel === filter.value
                ? "border-[#1c133b] bg-[#1c133b] text-white"
                : "border-[#EDEAF5] bg-[#fbf9ff] text-[#524096] hover:border-[#524096]"
            }`}
            href={filter.href}
            key={filter.value}
          >
            {filter.label}
          </Link>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="bg-muted/50 text-left">
              <th className="p-3">When</th>
              <th className="p-3">Channel</th>
              <th className="p-3">Message</th>
              <th className="p-3">Recipient</th>
              <th className="p-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const recipient =
                row.user?.full_name ||
                row.user?.email ||
                row.recipient_email ||
                row.recipient_phone ||
                "Unknown";
              return (
                <tr className="border-t" key={row.id}>
                  <td className="p-3 whitespace-nowrap text-muted-foreground">
                    {ukDateTime(row.created_at)}
                  </td>
                  <td className="p-3 capitalize">{row.channel || "email"}</td>
                  <td className="p-3">
                    <p className="font-medium">
                      {row.subject || row.template}
                    </p>
                    {row.error ? (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {row.error}
                      </p>
                    ) : null}
                    <div className="mt-1 flex flex-wrap gap-2 text-xs">
                      {row.user_id ? (
                        <Link
                          className="text-[#524096] hover:underline"
                          href={`/admin/customer/${row.user_id}`}
                        >
                          Customer
                        </Link>
                      ) : null}
                      {row.booking_id ? (
                        <Link
                          className="text-[#524096] hover:underline"
                          href={`/admin/booking/${row.booking_id}`}
                        >
                          Booking
                        </Link>
                      ) : null}
                    </div>
                  </td>
                  <td className="p-3">{recipient}</td>
                  <td className="p-3 capitalize text-red-700">
                    {row.status.replaceAll("_", " ")}
                  </td>
                </tr>
              );
            })}
            {!rows.length ? (
              <tr>
                <td
                  className="p-8 text-center text-muted-foreground"
                  colSpan={5}
                >
                  No failed deliveries in this filter.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
