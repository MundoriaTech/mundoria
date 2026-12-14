import { BookingsTable } from "@/components/admin/bookings-table";
import { adminBookingClassification, BOOKING_TEST_ACTIONS, markedTestBookings } from "@/lib/admin/booking-classification";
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
  const admin = createAdminClient();
  const [{ data }, { data: marks, error: marksError }] = await Promise.all([
    fetchAllRows((from, to) =>
      admin
        .from("bookings")
        .select(
          "*,address:addresses(*),customer:profiles!bookings_customer_id_fkey(full_name,email),cleaner_profile:profiles!bookings_cleaner_id_fkey(full_name)",
        )
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    fetchAllRows((from, to) =>
      admin
        .from("admin_action_logs")
        .select("entity_id,action")
        .eq("entity_type", "booking")
        .eq("result", "success")
        .in("action", BOOKING_TEST_ACTIONS)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    ),
  ]);
  const testMarks = markedTestBookings(marks);
  const bookings = (data as AdminBooking[]).map((booking) => {
    const customer = Array.isArray(booking.customer) ? booking.customer[0] : booking.customer;
    return {
      ...booking,
      classification: adminBookingClassification(booking.customer_id, customer?.email, testMarks.get(booking.id)),
      customer: customer ? { full_name: customer.full_name } : null,
    };
  });
  return (
    <div className="min-w-0">
      <BookingsTable
        bookings={bookings}
        testMarksUnavailable={Boolean(marksError)}
        initialFrom={searchParams.from ?? ""}
        initialService={searchParams.service ?? ""}
        initialStatus={searchParams.status ?? ""}
        initialTo={searchParams.to ?? ""}
        initialZone={searchParams.zone ?? ""}
      />
    </div>
  );
}
