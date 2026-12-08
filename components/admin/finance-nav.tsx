import Link from "next/link";

const TABS = [
  { href: "/admin/finance", key: "overview", label: "Overview" },
  { href: "/admin/finance/transactions", key: "transactions", label: "Transactions" },
  { href: "/admin/finance/documents", key: "documents", label: "Documents" },
  { href: "/admin/payouts", key: "payouts", label: "Payouts" },
] as const;

export type FinanceTab = (typeof TABS)[number]["key"];

/** Tabs across the finance pages. */
export function FinanceNav({ active }: { active: FinanceTab }) {
  return (
    <nav aria-label="Finance" className="flex gap-1 overflow-x-auto border-b border-[#EDEAF5]">
      {TABS.map((tab) => (
        <Link
          aria-current={tab.key === active ? "page" : undefined}
          className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium ${
            tab.key === active
              ? "border-primary text-[#1E1848]"
              : "border-transparent text-[#6f6a82] hover:text-[#1E1848]"
          }`}
          href={tab.href}
          key={tab.key}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/** Period chips shared by Overview and Transactions. */
export function PeriodChips({
  basePath,
  current,
  periods,
}: {
  basePath: string;
  current: string;
  periods: ReadonlyArray<{ key: string; label: string }>;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {periods.map((item) => (
        <Link
          className={`rounded-full border px-3 py-1 text-sm font-medium ${
            item.key === current ? "border-primary bg-primary text-primary-foreground" : "bg-card"
          }`}
          href={`${basePath}?period=${item.key}`}
          key={item.key}
        >
          {item.label}
        </Link>
      ))}
    </div>
  );
}

/** Headline figure in the dashboard card style. */
export function StatCard({
  change,
  hint,
  label,
  tone = "neutral",
  value,
}: {
  change?: string | null;
  hint?: string;
  label: string;
  tone?: "up" | "down" | "neutral" | "warn";
  value: string;
}) {
  const toneClass =
    tone === "up"
      ? "text-emerald-700"
      : tone === "down"
        ? "text-red-700"
        : tone === "warn"
          ? "text-amber-800"
          : "text-[#6f6a82]";
  return (
    <div className="min-w-0 rounded-[1.25rem] border border-[#EDEAF5] bg-white p-4 shadow-[0_4px_12px_rgba(82,64,150,0.05)] sm:p-5">
      <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#6f6a82]">{label}</p>
      <p className="mt-2 break-words text-xl font-semibold sm:text-2xl tracking-[-0.03em] text-[#1E1848] tabular-nums">{value}</p>
      {change || hint ? (
        <p className={`mt-1 text-xs ${toneClass}`}>{change ?? hint}</p>
      ) : null}
    </div>
  );
}
