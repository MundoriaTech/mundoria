import Link from "next/link";

import { formatMoney } from "@/lib/customer/services";

export type CreditNoteRow = {
  bookingId: string | null;
  id: string;
  issuedAt: string | null;
  number: string | null;
  totalPence: number;
};

export type RefundedBookingRow = {
  id: string;
  refundedAt: string | null;
  totalPence: number;
};

export function CustomerCreditsPanel({
  creditNotes,
  refundedBookings,
}: {
  creditNotes: CreditNoteRow[];
  refundedBookings: RefundedBookingRow[];
}) {
  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">Credits & refunds</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Issued credit notes and bookings with refunded payments (read-only)
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Credit notes
          </p>
          {creditNotes.length ? (
            <ul className="mt-2 space-y-2 text-sm">
              {creditNotes.map((row) => (
                <li key={row.id}>
                  <span className="font-medium">
                    {row.number || row.id.slice(0, 8)} · {formatMoney(row.totalPence)}
                  </span>
                  {row.bookingId ? (
                    <>
                      {" · "}
                      <Link
                        className="text-[#524096] hover:underline"
                        href={`/admin/booking/${row.bookingId}`}
                      >
                        Booking
                      </Link>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">None</p>
          )}
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Refunded bookings
          </p>
          {refundedBookings.length ? (
            <ul className="mt-2 space-y-2 text-sm">
              {refundedBookings.map((row) => (
                <li key={row.id}>
                  <Link
                    className="font-medium text-[#524096] hover:underline"
                    href={`/admin/booking/${row.id}`}
                  >
                    {row.id.slice(0, 8)}
                  </Link>
                  {" · "}
                  {formatMoney(row.totalPence)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">None</p>
          )}
        </div>
      </div>
    </section>
  );
}
