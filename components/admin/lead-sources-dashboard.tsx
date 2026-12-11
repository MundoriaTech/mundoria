"use client";

import Link from "next/link";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  CHANNEL_COLORS,
  CHANNEL_HELP,
  CHANNEL_LABELS,
  PROMO_COLORS,
  PROMO_HELP,
  type ChannelKey,
  type LeadSourcesSnapshot,
  type PromoKey,
} from "@/lib/admin/lead-sources";

export function LeadSourcesDashboard({
  rangeLabel,
  snapshot,
}: {
  rangeLabel: string;
  snapshot: LeadSourcesSnapshot;
}) {
  const channelPie = snapshot.byChannel.map((row) => ({
    ...row,
    fill: CHANNEL_COLORS[row.key as ChannelKey] ?? "#c4bdd4",
  }));
  const promoBars = snapshot.byPromo.map((row) => ({
    ...row,
    fill: PROMO_COLORS[row.key as PromoKey] ?? "#c4bdd4",
  }));

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            hint: "Lead records created in the selected dates.",
            label: "Leads in range",
            value: String(snapshot.totals.leads),
          },
          {
            hint: "Of those, how many were created in the last 7 days.",
            label: "New in last 7 days",
            value: String(snapshot.totals.last7Days),
          },
          {
            hint: "Leads in this range who later booked (booked_at is set).",
            label: "Booked from these leads",
            value: String(snapshot.totals.booked),
          },
          {
            hint: "Created-at window for every chart on this page.",
            label: "Range",
            value: rangeLabel,
          },
        ].map((tile) => (
          <div className="rounded-xl border bg-card px-4 py-3" key={tile.label}>
            <p className="text-xs font-medium text-muted-foreground">{tile.label}</p>
            <p className="mt-1 text-2xl font-semibold text-[#1c133b]">{tile.value}</p>
            <p className="mt-1 text-xs leading-5 text-[#5a5470]">{tile.hint}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-[1.25rem] border border-[#e8e0f4] bg-white p-4 shadow-[0_12px_28px_rgba(49,44,121,0.04)] sm:p-5">
          <h2 className="font-semibold text-[#1c133b]">By channel</h2>
          <p className="text-sm leading-6 text-[#5a5470]">
            How they reached Mundoria: paid ads, our own pages, signup, Mag,
            referral, or the desk. Each lead sits in one channel.
          </p>
          <div className="mt-4 h-64">
            {channelPie.length ? (
              <ResponsiveContainer height="100%" width="100%">
                <PieChart>
                  <Pie
                    data={channelPie}
                    dataKey="value"
                    innerRadius={55}
                    nameKey="label"
                    outerRadius={95}
                    paddingAngle={2}
                  >
                    {channelPie.map((entry) => (
                      <Cell fill={entry.fill} key={entry.key} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      border: "1px solid #e8e0f4",
                      borderRadius: 12,
                      background: "#fff",
                    }}
                    formatter={(value, _name, item) => [
                      `${Number(value)} lead${Number(value) === 1 ? "" : "s"}`,
                      String(item?.payload?.label ?? ""),
                    ]}
                  />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart />
            )}
          </div>
          <ul className="mt-2 space-y-2.5 text-sm">
            {snapshot.byChannel.map((row) => (
              <li className="flex items-start justify-between gap-3" key={row.key}>
                <span className="flex min-w-0 items-start gap-2">
                  <span
                    aria-hidden
                    className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{
                      background: CHANNEL_COLORS[row.key as ChannelKey] ?? "#c4bdd4",
                    }}
                  />
                  <span className="min-w-0">
                    <span className="block font-medium text-[#1c133b]">{row.label}</span>
                    <span className="block text-xs leading-5 text-[#5a5470]">
                      {CHANNEL_HELP[row.key as ChannelKey] ?? ""}
                    </span>
                  </span>
                </span>
                <span className="shrink-0 font-semibold text-[#1c133b]">{row.value}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-[1.25rem] border border-[#e8e0f4] bg-white p-4 shadow-[0_12px_28px_rgba(49,44,121,0.04)] sm:p-5">
          <h2 className="font-semibold text-[#1c133b]">By promo / offer type</h2>
          <p className="text-sm leading-6 text-[#5a5470]">
            Which deal was attached. Most website and desk leads have no promo.
            A Meta click with 20% off is Meta in the channel chart and Meta 20%
            here.
          </p>
          <div className="mt-4 h-64">
            {promoBars.some((row) => row.value > 0) ? (
              <ResponsiveContainer height="100%" width="100%">
                <BarChart data={promoBars} layout="vertical" margin={{ left: 8, right: 12 }}>
                  <CartesianGrid stroke="#efe8f8" strokeDasharray="3 3" horizontal={false} />
                  <XAxis allowDecimals={false} axisLine={false} tick={{ fill: "#6f6a82", fontSize: 11 }} tickLine={false} type="number" />
                  <YAxis
                    axisLine={false}
                    dataKey="label"
                    tick={{ fill: "#6f6a82", fontSize: 11 }}
                    tickLine={false}
                    type="category"
                    width={130}
                  />
                  <Tooltip
                    contentStyle={{
                      border: "1px solid #e8e0f4",
                      borderRadius: 12,
                      background: "#fff",
                    }}
                    formatter={(value) => [`${Number(value)} leads`, "Count"]}
                  />
                  <Bar dataKey="value" radius={[0, 8, 8, 0]}>
                    {promoBars.map((entry) => (
                      <Cell fill={entry.fill} key={entry.key} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart />
            )}
          </div>
          <ul className="mt-3 space-y-2.5 text-sm">
            {snapshot.byPromo.map((row) => (
              <li className="flex items-start justify-between gap-3" key={row.key}>
                <span className="min-w-0">
                  <span className="block font-medium text-[#1c133b]">{row.label}</span>
                  <span className="block text-xs leading-5 text-[#5a5470]">
                    {PROMO_HELP[row.key as PromoKey] ?? ""}
                  </span>
                </span>
                <span className="shrink-0 font-semibold text-[#1c133b]">{row.value}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="rounded-[1.25rem] border border-[#e8e0f4] bg-white p-4 shadow-[0_12px_28px_rgba(49,44,121,0.04)] sm:p-5">
        <h2 className="font-semibold text-[#1c133b]">Leads over time</h2>
        <p className="text-sm leading-6 text-[#5a5470]">
          New leads each day by the date the record was created.
        </p>
        <div className="mt-4 h-56 sm:h-72">
          {snapshot.daily.some((point) => point.leads > 0) ? (
            <ResponsiveContainer height="100%" width="100%">
              <BarChart data={snapshot.daily}>
                <CartesianGrid stroke="#efe8f8" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  axisLine={false}
                  dataKey="date"
                  tick={{ fill: "#6f6a82", fontSize: 11 }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tick={{ fill: "#6f6a82", fontSize: 11 }}
                  tickLine={false}
                  width={40}
                />
                <Tooltip
                  contentStyle={{
                    border: "1px solid #e8e0f4",
                    borderRadius: 12,
                    background: "#fff",
                  }}
                  formatter={(value) => [`${Number(value)} leads`, "New leads"]}
                />
                <Bar dataKey="leads" fill="#823fb2" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <EmptyChart />
          )}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-[1.25rem] border border-[#e8e0f4] bg-white p-4 sm:p-5">
          <h2 className="font-semibold text-[#1c133b]">Top campaigns / tags</h2>
          <p className="text-sm leading-6 text-[#5a5470]">
            Ad campaign names when tracking was on the link. If there is no
            campaign, we show the traffic source instead, or &quot;No campaign
            tag&quot;.
          </p>
          {snapshot.campaigns.length ? (
            <ul className="mt-3 divide-y text-sm">
              {snapshot.campaigns.map((row) => (
                <li
                  className="flex items-center justify-between gap-3 py-2.5"
                  key={`${row.channel}-${row.campaign}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-[#1c133b]">
                      {row.campaign}
                    </span>
                    <span className="text-xs text-[#5a5470]">
                      {CHANNEL_LABELS[row.channel]}
                    </span>
                  </span>
                  <span className="shrink-0 text-[#5a5470]">
                    {row.leads} lead{row.leads === 1 ? "" : "s"}
                    {row.booked ? ` · ${row.booked} booked` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-[#5a5470]">No campaign tags in this range.</p>
          )}
        </section>

        <section className="rounded-[1.25rem] border border-[#e8e0f4] bg-white p-4 sm:p-5">
          <h2 className="font-semibold text-[#1c133b]">Raw lead sources</h2>
          <p className="text-sm leading-6 text-[#5a5470]">
            The source recorded by the form or ad. Known tags have readable labels.
          </p>
          {snapshot.byRawSource.length ? (
            <ul className="mt-3 divide-y text-sm">
              {snapshot.byRawSource.map((row) => (
                <li className="flex items-center justify-between gap-3 py-2.5" key={row.key}>
                  <span className="min-w-0 break-words font-medium text-[#1c133b]">
                    {row.label}
                    {row.label !== row.key ? (
                      <code className="mt-0.5 block text-xs font-normal text-[#5a5470]">{row.key}</code>
                    ) : null}
                  </span>
                  <span className="shrink-0 font-semibold text-[#1c133b]">{row.value}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-[#5a5470]">No leads in this range.</p>
          )}
          <p className="mt-4 text-sm text-[#5a5470]">
            Open the full desks:{" "}
            <Link className="font-semibold text-[#524096] underline-offset-2 hover:underline" href="/admin/leads">
              Leads
            </Link>
            {" · "}
            <Link className="font-semibold text-[#524096] underline-offset-2 hover:underline" href="/admin/callback-leads">
              Callbacks
            </Link>
            {" · "}
            <Link className="font-semibold text-[#524096] underline-offset-2 hover:underline" href="/admin/meta-leads">
              Meta 20%
            </Link>
          </p>
        </section>
      </div>
    </div>
  );
}

function EmptyChart() {
  return (
    <div className="flex h-full items-center justify-center rounded-2xl bg-[#f7f4fb] text-sm text-[#5a5470]">
      No leads in this range yet.
    </div>
  );
}
