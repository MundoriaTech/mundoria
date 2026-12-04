import Link from "next/link";

export type SupportChip = { href: string; label: string };

export function CustomerSupportRecords({ chips }: { chips: SupportChip[] }) {
  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">Support & cases</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Unified cases, inbox threads, disputes, safety alerts, incidents and
        chargebacks
      </p>
      {chips.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {chips.map((chip) => (
            <Link
              className="rounded-full border border-[#EDEAF5] bg-[#fbf9ff] px-3 py-1 text-xs font-semibold text-[#524096] transition hover:border-[#524096]"
              href={chip.href}
              key={chip.href}
            >
              {chip.label}
            </Link>
          ))}
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">No linked cases.</p>
      )}
    </section>
  );
}
