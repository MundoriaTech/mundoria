import Link from "next/link";

import { LeadSourcesRangeFilter } from "@/components/admin/lead-sources-range-filter";
import {
  buildEmailEngagement,
  CONVERSION_WINDOW_DAYS,
  lifecycleIdFromKey,
  type EngagementBooking,
  type EngagementLead,
  type EngagementMessage,
} from "@/lib/admin/email-engagement";
import { requireAdminArea } from "@/lib/admin/page-access";
import { formatMoney } from "@/lib/customer/services";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

export const metadata = { title: "Email engagement" };
export const dynamic = "force-dynamic";

const RANGES = [
  { days: 7, label: "7 days", value: "7" },
  { days: 30, label: "30 days", value: "30" },
  { days: 90, label: "90 days", value: "90" },
  { days: null, label: "All time", value: "all" },
] as const;

const CHUNK = 200;

function resolveRange(raw: string | string[] | undefined) {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return RANGES.find((item) => item.value === value) ?? RANGES[1];
}

function sinceIso(days: number) {
  const from = new Date();
  from.setUTCHours(0, 0, 0, 0);
  from.setUTCDate(from.getUTCDate() - days);
  return from.toISOString();
}

function chunks<T>(items: T[]) {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK));
  return out;
}

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  month: "short",
  timeZone: "Europe/London",
});

function percent(value: number) {
  return `${Math.round(value * 1000) / 10}%`;
}

async function load(since: string | null) {
  const admin = createAdminClient();
  const messages = await fetchAllRows<EngagementMessage>((from, to) => {
    let query = admin
      .from("outreach_messages")
      .select("id,lead_id,enrollment_id,provider_id,subject,created_at")
      .eq("channel", "email")
      .eq("direction", "outbound")
      .eq("status", "sent")
      .order("created_at", { ascending: false });
    if (since) query = query.gte("created_at", since);
    return query.range(from, to);
  });
  if (messages.error) throw new Error(messages.error.message);
  const rows = messages.data;

  const leadIds = Array.from(new Set(rows.map((row) => row.lead_id)));
  const enrollmentIds = Array.from(new Set(rows.map((row) => row.enrollment_id).filter((id): id is string => Boolean(id))));
  const providerIds = Array.from(new Set(rows.map((row) => row.provider_id).filter((id): id is string => Boolean(id))));

  const [leadPages, enrollmentPages, lifecyclePages, clickPages] = await Promise.all([
    Promise.all(chunks(leadIds).map((ids) =>
      admin.from("leads").select("id,first_name,last_name,email,profile_id,booked_at").in("id", ids))),
    Promise.all(chunks(enrollmentIds).map((ids) =>
      admin.from("outreach_enrollments").select("id,journey").in("id", ids))),
    Promise.all(chunks(providerIds).map((ids) =>
      admin.from("lifecycle_email_deliveries").select("event_key,provider_id").in("provider_id", ids))),
    Promise.all(chunks(providerIds).map((ids) =>
      admin.from("email_clicks").select("provider_message_id").in("provider_message_id", ids).limit(10000))),
  ]);
  const failed = [...leadPages, ...enrollmentPages, ...lifecyclePages, ...clickPages].find((page) => page.error);
  if (failed?.error) throw new Error(failed.error.message);

  const leads = leadPages.flatMap((page) => (page.data ?? []) as EngagementLead[]);
  const journeys = new Map(enrollmentPages.flatMap((page) => (page.data ?? []).map((row) => [String(row.id), String(row.journey)] as const)));
  const lifecycle = new Map<string, string>();
  for (const page of lifecyclePages) {
    for (const row of page.data ?? []) {
      const id = lifecycleIdFromKey(String(row.event_key));
      if (id && row.provider_id) lifecycle.set(String(row.provider_id), id);
    }
  }

  const clicked = new Set(clickPages.flatMap((page) => (page.data ?? []).map((row) => String(row.provider_message_id))));

  const profileIds = Array.from(new Set(leads.map((lead) => lead.profile_id).filter((id): id is string => Boolean(id))));
  const bookingPages = await Promise.all(chunks(profileIds).map((ids) => {
    let query = admin.from("bookings").select("id,customer_id,created_at,status,amount_total").in("customer_id", ids);
    if (since) query = query.gte("created_at", since);
    return query.limit(5000);
  }));
  const bookingError = bookingPages.find((page) => page.error);
  if (bookingError?.error) throw new Error(bookingError.error.message);
  const bookings = bookingPages.flatMap((page) => (page.data ?? []) as EngagementBooking[]);

  return buildEmailEngagement({ bookings, clicked, journeys, leads, lifecycle, messages: rows });
}

const card = "rounded-[1.25rem] border border-[#e8e0f4] bg-white p-4 shadow-[0_12px_28px_rgba(49,44,121,0.04)] sm:p-5";

export default async function AdminEmailEngagementPage({
  searchParams,
}: {
  searchParams: { range?: string | string[] };
}) {
  await requireAdminArea("leads");
  const range = resolveRange(searchParams.range);
  const since = range.days == null ? null : sinceIso(range.days);

  let snapshot: Awaited<ReturnType<typeof load>> | null = null;
  try {
    snapshot = await load(since);
  } catch (error) {
    console.error("[email-engagement] load failed", error);
  }

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
          Follow-up and lifecycle emails sent to customers and leads, and who
          booked afterwards. A booking counts when it was made within{" "}
          {CONVERSION_WINDOW_DAYS} days of an email, and is credited to the
          latest email before it. Cancelled bookings are listed but not counted.
          Clicks come from Resend link tracking and are counted once per
          person. Zoho Campaigns sends are not included.
        </p>
        <LeadSourcesRangeFilter
          basePath="/admin/email-engagement"
          label="Email engagement date range"
          options={RANGES.map((item) => ({ label: item.label, value: item.value }))}
          value={range.value}
        />
      </div>

      {!snapshot ? (
        <p className="text-sm text-[#9a3412]">Email engagement could not be loaded. Refresh the page.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {[
              { hint: "Emails that left Mundoria in these dates.", label: "Emails sent", value: String(snapshot.totals.sent) },
              { hint: "Different people who got at least one.", label: "People emailed", value: String(snapshot.totals.people) },
              {
                hint: "Clicked a link in at least one email.",
                label: "Clicked",
                value: `${snapshot.totals.clicked} · ${percent(snapshot.totals.clickRate)}`,
              },
              {
                hint: `Booked within ${CONVERSION_WINDOW_DAYS} days of an email.`,
                label: "Converted",
                value: `${snapshot.totals.converted} · ${percent(snapshot.totals.conversionRate)}`,
              },
              { hint: "Value of the bookings credited to emails.", label: "Booking value", value: formatMoney(snapshot.totals.revenue) },
            ].map((tile) => (
              <div className="rounded-xl border bg-card px-4 py-3" key={tile.label}>
                <p className="text-xs font-medium text-muted-foreground">{tile.label}</p>
                <p className="mt-1 text-2xl font-semibold text-[#1c133b]">{tile.value}</p>
                <p className="mt-1 text-xs leading-5 text-[#5a5470]">{tile.hint}</p>
              </div>
            ))}
          </div>

          <section className={card}>
            <h2 className="font-semibold text-[#1c133b]">By email series</h2>
            <p className="text-sm leading-6 text-[#5a5470]">
              Which follow-up series or lifecycle email brought the booking.
            </p>
            {snapshot.byCampaign.length ? (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="text-left text-xs text-[#6f6a82]">
                    <tr>
                      <th className="pb-2 font-medium">Series</th>
                      <th className="pb-2 text-right font-medium">Sent</th>
                      <th className="pb-2 text-right font-medium">People</th>
                      <th className="pb-2 text-right font-medium">Clicked</th>
                      <th className="pb-2 text-right font-medium">Booked</th>
                      <th className="pb-2 text-right font-medium">Rate</th>
                      <th className="pb-2 text-right font-medium">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snapshot.byCampaign.map((row) => (
                      <tr className="border-t border-[#efe8f8]" key={row.key}>
                        <td className="py-2.5 font-medium text-[#1c133b]">{row.label}</td>
                        <td className="py-2.5 text-right tabular-nums">{row.sent}</td>
                        <td className="py-2.5 text-right tabular-nums">{row.people}</td>
                        <td className="py-2.5 text-right tabular-nums">
                          {row.clicked} <span className="text-xs text-[#6f6a82]">({percent(row.clickRate)})</span>
                        </td>
                        <td className="py-2.5 text-right font-semibold tabular-nums text-[#1c133b]">{row.converted}</td>
                        <td className="py-2.5 text-right tabular-nums">{percent(row.conversionRate)}</td>
                        <td className="py-2.5 text-right tabular-nums">{formatMoney(row.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-4 text-sm text-[#5a5470]">No emails sent in these dates.</p>
            )}
          </section>

          <section className={card}>
            <h2 className="font-semibold text-[#1c133b]">People who booked after an email</h2>
            <p className="text-sm leading-6 text-[#5a5470]">
              Newest first. The email shown is the last one they got before booking.
            </p>
            {snapshot.conversions.length ? (
              <ul className="mt-4 divide-y divide-[#efe8f8]">
                {snapshot.conversions.map((row) => (
                  <li className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4" key={`${row.leadId}:${row.bookingId ?? row.bookedAt}`}>
                    <div className="min-w-0">
                      <Link className="font-medium text-[#524096] hover:underline" href={`/admin/leads/${row.leadId}`}>
                        {row.name}
                      </Link>
                      <p className="text-xs leading-5 text-[#5a5470]">
                        {row.campaign}
                        {row.subject ? ` · “${row.subject}”` : ""}
                        {row.clicked ? " · clicked the link" : ""}
                      </p>
                      <p className="text-xs leading-5 text-[#6f6a82]">
                        Emailed {dateFormat.format(new Date(row.emailedAt))} · booked {dateFormat.format(new Date(row.bookedAt))}
                      </p>
                    </div>
                    <div className="shrink-0 text-sm sm:text-right">
                      {row.bookingId ? (
                        <Link className="font-semibold text-[#1c133b] hover:underline" href={`/admin/booking/${row.bookingId}`}>
                          {formatMoney(row.amount)}
                        </Link>
                      ) : (
                        <span className="text-[#5a5470]">Marked booked</span>
                      )}
                      {row.bookingStatus && /cancel/i.test(row.bookingStatus) ? (
                        <p className="text-xs text-[#9a3412]">Cancelled, not counted</p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-[#5a5470]">Nobody has booked after an email in these dates yet.</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
