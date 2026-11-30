"use client";

import Link from "next/link";
import { useState } from "react";

import { BookingEditPanel, type BookingEditPanelProps } from "@/components/admin/booking-edit-panel";
import { AppModal } from "@/components/shared/app-modal";

import {
  PagedList,
  PagedTable,
} from "@/components/shared/paged-list";
import { bookingServiceName, formatMoney } from "@/lib/customer/services";
import { PAGE_SIZES } from "@/lib/pagination";
import type { ServiceType } from "@/types/customer";

export type AdminCustomerBookingRow = {
  amount_total: number | null;
  cleaner_profile: { full_name: string | null } | null;
  id: string;
  payment_status: string;
  scheduled_date: string;
  scheduled_start_time: string | null;
  service_type: ServiceType;
  status: string;
};

export function CustomerBookingsPanel({
  bookings,
  editPanels = {},
}: {
  bookings: AdminCustomerBookingRow[];
  /** Edit panel settings for each booking that can still be changed. */
  editPanels?: Record<string, BookingEditPanelProps>;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = editingId ? editPanels[editingId] : null;
  const editingBooking = editingId ? bookings.find((booking) => booking.id === editingId) : null;

  const editButton = (booking: AdminCustomerBookingRow) =>
    editPanels[booking.id] ? (
      <button
        className="text-sm font-medium text-[#6a45b8] hover:underline"
        onClick={(event) => {
          event.preventDefault();
          setEditingId(booking.id);
        }}
        type="button"
      >
        Edit
      </button>
    ) : null;

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">Bookings</h2>
      {editing && editingBooking ? (
        <AppModal
          className="max-w-2xl"
          description={`${bookingServiceName(editingBooking)} · ${editingBooking.scheduled_date} ${
            editingBooking.scheduled_start_time?.slice(0, 5) ?? ""
          }`}
          dismissOnOverlay={false}
          onClose={() => setEditingId(null)}
          title="Edit booking"
        >
          <BookingEditPanel {...editing} onClose={() => setEditingId(null)} startOpen />
        </AppModal>
      ) : null}
      <PagedList
        className="mt-4 md:hidden"
        empty={
          <p className="text-sm text-muted-foreground">No bookings yet.</p>
        }
        items={bookings}
        listClassName="space-y-3"
        pageSize={PAGE_SIZES.admin}
        renderItem={(booking) => (
          <Link
            className="block rounded-lg border p-3 transition active:bg-muted/40"
            href={`/admin/booking/${booking.id}`}
            key={booking.id}
          >
            <p className="font-medium">
              {bookingServiceName(booking)}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {booking.scheduled_date} · {booking.status.replaceAll("_", " ")}
            </p>
            <div className="mt-1 flex items-center justify-between">
              <p className="text-sm font-semibold">{formatMoney(booking.amount_total)}</p>
              {editButton(booking)}
            </div>
          </Link>
        )}
      />
      <PagedTable
        className="mt-4 hidden md:block"
        empty="No bookings yet."
        headers={[
          "Service",
          "Date",
          "Status",
          "Payment",
          "Cleaner",
          "Amount",
          "",
        ]}
        items={bookings}
        pageSize={PAGE_SIZES.admin}
        renderRow={(booking) => (
          <tr className="border-t" key={booking.id}>
            <td className="p-3">{bookingServiceName(booking)}</td>
            <td>
              {booking.scheduled_date}{" "}
              {booking.scheduled_start_time?.slice(0, 5)}
            </td>
            <td className="capitalize">
              {booking.status.replaceAll("_", " ")}
            </td>
            <td className="capitalize">{booking.payment_status}</td>
            <td>{booking.cleaner_profile?.full_name ?? "-"}</td>
            <td>{formatMoney(booking.amount_total)}</td>
            <td>
              <div className="flex items-center gap-3">
                <Link
                  className="text-primary hover:underline"
                  href={`/admin/booking/${booking.id}`}
                >
                  Open
                </Link>
                {editButton(booking)}
              </div>
            </td>
          </tr>
        )}
      />
    </section>
  );
}
