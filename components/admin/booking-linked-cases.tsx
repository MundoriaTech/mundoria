import Link from "next/link";

import { createAdminClient } from "@/lib/supabase/admin";

export async function BookingLinkedCases({ bookingId }: { bookingId: string }) {
  const admin = createAdminClient();
  const [
    { data: disputes },
    { data: safety },
    { data: incidents },
    { data: chargebacks },
  ] = await Promise.all([
    admin
      .from("disputes")
      .select("id,type,status")
      .eq("booking_id", bookingId)
      .order("created_at", { ascending: false })
      .limit(20),
    admin
      .from("booking_safety_alerts")
      .select("id,status")
      .eq("booking_id", bookingId)
      .order("created_at", { ascending: false })
      .limit(20),
    admin
      .from("cleaner_incidents")
      .select("id,category,status")
      .eq("booking_id", bookingId)
      .order("created_at", { ascending: false })
      .limit(20),
    admin
      .from("stripe_chargebacks")
      .select("id,status")
      .eq("booking_id", bookingId)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const chips: { href: string; label: string }[] = [
    ...(disputes ?? []).map((row) => ({
      href: `/admin/disputes/${row.id}`,
      label: `Dispute · ${(row.type as string).replaceAll("_", " ")} · ${row.status}`,
    })),
    ...(safety ?? []).map((row) => ({
      href: `/admin/safety/${row.id}`,
      label: `Safety · ${row.status}`,
    })),
    ...(incidents ?? []).map((row) => ({
      href: `/admin/incidents/${row.id}`,
      label: `Incident · ${String(row.category ?? "case").replaceAll("_", " ")} · ${row.status}`,
    })),
    ...(chargebacks ?? []).map((row) => ({
      href: `/admin/chargebacks/${row.id}`,
      label: `Chargeback · ${row.status}`,
    })),
  ];

  if (!chips.length) return null;

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">Linked cases</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Disputes, safety alerts, incidents and chargebacks on this booking
      </p>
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
    </section>
  );
}
