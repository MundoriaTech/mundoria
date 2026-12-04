import { BookingsTable } from "@/components/admin/bookings-table";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AdminBooking } from "@/types/admin";

export default async function AdminBookingsPage({
  searchParams,
}: {
  searchParams: {
    from?: string;
    service?: string;
    status?: string;
    to?: string;
    zone?: string;
  };
}) {
  const { data } = await fetchAllRows((from, to) =>
    createAdminClient()
      .from("bookings")
      .select(
        "*,address:addresses(*),customer:profiles!bookings_customer_id_fkey(full_name),cleaner_profile:profiles!bookings_cleaner_id_fkey(full_name)",
      )
      .order("created_at", { ascending: false })
      .range(from, to),
  );
  return (
    <div className="min-w-0">
      <BookingsTable
        bookings={(data ?? []) as AdminBooking[]}
        initialFrom={searchParams.from ?? ""}
        initialService={searchParams.service ?? ""}
        initialStatus={searchParams.status ?? ""}
        initialTo={searchParams.to ?? ""}
        initialZone={searchParams.zone ?? ""}
      />
    </div>
  );
}
