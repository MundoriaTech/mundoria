"use client";

import { Bar, BarChart, Cell, LabelList, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const INK = "#1c133b";
const MUTED = "#6f6a82";
const BRAND = "#524096";
const TOOLTIP = { background: "#fff", border: "1px solid #e8e0f4", borderRadius: 12, fontSize: 12 };

/** Registered → ready: one series, so no legend; values labelled at the bar ends. */
export function RecruitmentFunnel({ steps }: { steps: Array<{ hint: string; label: string; value: number }> }) {
  return (
    <div className="h-[230px] min-w-0">
      <ResponsiveContainer height="100%" width="100%">
        <BarChart barCategoryGap={10} data={steps} layout="vertical" margin={{ bottom: 0, left: 0, right: 44, top: 0 }}>
          <XAxis hide type="number" />
          <YAxis axisLine={false} dataKey="label" tick={{ fill: INK, fontSize: 12 }} tickLine={false} type="category" width={150} />
          <Tooltip
            contentStyle={TOOLTIP}
            cursor={{ fill: "#f3eef8" }}
            formatter={(value, _name, item) => [`${value} cleaners`, (item.payload as { hint: string }).hint]}
          />
          <Bar dataKey="value" radius={[0, 4, 4, 0]}>
            {steps.map((step, index) => (
              <Cell fill={BRAND} fillOpacity={1 - index * 0.14} key={step.label} />
            ))}
            <LabelList dataKey="value" fill={INK} fontSize={13} fontWeight={600} position="right" />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const COVERAGE_COLOURS = { Limited: "#d97706", None: "#dc2626", Strong: "#16a34a" } as const;

/** Places by coverage level. Status colours always sit next to their label and count. */
export function CoverageDonut({ counts }: { counts: Record<"Strong" | "Limited" | "None", number> }) {
  const data = (["Strong", "Limited", "None"] as const).map((name) => ({ name, value: counts[name] }));
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const notes = { Limited: "1–2 approved cleaners", None: "no approved cleaner", Strong: "3+ approved cleaners" };
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="relative h-[170px] w-[170px] shrink-0">
        <ResponsiveContainer height="100%" width="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              innerRadius={54}
              isAnimationActive={false}
              nameKey="name"
              outerRadius={80}
              paddingAngle={2}
              stroke="#fff"
              strokeWidth={2}
            >
              {data.map((d) => (
                <Cell fill={COVERAGE_COLOURS[d.name]} key={d.name} />
              ))}
            </Pie>
            <Tooltip contentStyle={TOOLTIP} formatter={(value, name) => [`${value} places`, `${name} cover`]} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold text-[#1E1848]">{total}</span>
          <span className="text-[11px] text-[#6f6a82]">places</span>
        </div>
      </div>
      <ul className="w-full space-y-2 text-sm">
        {data.map((d) => (
          <li className="flex items-center gap-2" key={d.name}>
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: COVERAGE_COLOURS[d.name] }} />
            <span className="font-medium text-[#1c133b]">{d.name}</span>
            <span className="text-xs text-[#6f6a82]">{notes[d.name]}</span>
            <span className="ml-auto font-semibold text-[#1E1848]">{d.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Weekly hours offered against weekly hours booked: one unit, one axis. */
export function DemandSupplyChart({
  booked,
  supply,
  upcoming,
}: {
  booked: number;
  supply: number;
  upcoming: number;
}) {
  const data = [
    { fill: BRAND, label: "Offered by available cleaners", value: supply },
    { fill: "#9d8fd0", label: "Booked, last 30 days", value: booked },
    { fill: "#9d8fd0", label: "Booked, next 4 weeks", value: upcoming },
  ];
  return (
    <div className="h-[150px] min-w-0">
      <ResponsiveContainer height="100%" width="100%">
        <BarChart barCategoryGap={8} data={data} layout="vertical" margin={{ bottom: 0, left: 0, right: 56, top: 0 }}>
          <XAxis hide type="number" />
          <YAxis axisLine={false} dataKey="label" tick={{ fill: MUTED, fontSize: 12 }} tickLine={false} type="category" width={190} />
          <Tooltip contentStyle={TOOLTIP} cursor={{ fill: "#f3eef8" }} formatter={(value) => [`${value} hours a week`, ""]} />
          <Bar dataKey="value" radius={[0, 4, 4, 0]}>
            {data.map((d) => (
              <Cell fill={d.fill} key={d.label} />
            ))}
            <LabelList dataKey="value" fill={INK} fontSize={12} fontWeight={600} formatter={(v) => `${v} h`} position="right" />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
