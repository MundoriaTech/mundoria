"use client";

import { useState } from "react";
import { CleanerPayPanel } from "@/components/admin/cleaner-pay-panel";
import { AddressAutocompleteInput } from "@/components/customer/address-manager";
import { Chat } from "@/components/customer/chat";
import { RoomCountStepper } from "@/components/customer/room-count-stepper";
import { AppModal } from "@/components/shared/app-modal";
import { useFeedback } from "@/components/shared/feedback-provider";
import { CommandMenuTrigger } from "@/components/shared/command-menu";
import { PagedTable } from "@/components/shared/paged-list";
import { Button } from "@/components/ui/button";
import { cleanerHourlyPay } from "@/lib/payments/cleaner-pay";

export function UiReviewFixture() {
  const [rooms, setRooms] = useState<number | null>(null);
  const [value, setValue] = useState("");
  const [selected, setSelected] = useState("");
  const [sheet, setSheet] = useState(false);
  const [sheetAddress, setSheetAddress] = useState("");
  const [removed, setRemoved] = useState(false);
  const { toast } = useFeedback();
  return (
    <main className="mx-auto max-w-3xl space-y-6 p-4 pb-32">
      <h1 className="text-3xl font-semibold">Mundoria interaction review</h1>
      <CommandMenuTrigger />
      <AddressAutocompleteInput
        apiKey="fixture-only"
        id="review-address"
        label="Your full address"
        value={value}
        onQueryChange={setValue}
        onPlaceSelected={(place) =>
          setSelected(place.properties.formatted ?? "Selected")
        }
      />
      <div data-testid="room-controls" className="grid grid-cols-1 gap-5 min-[380px]:grid-cols-2">
        <RoomCountStepper
          label="Bedrooms"
          unitPlural="bedrooms"
          unitSingular="bedroom"
          value={rooms}
          onChange={setRooms}
        />
        <RoomCountStepper
          label="Bathrooms"
          unitPlural="bathrooms"
          unitSingular="bathroom"
          value={rooms}
          onChange={setRooms}
        />
      </div>
      <p data-testid="selection">{selected}</p>
      <Button onClick={() => setSheet(true)}>Open sheet</Button>
      {!removed ? (
        <Button
          onClick={() => {
            setRemoved(true);
            toast({ title: "Item removed", onUndo: () => setRemoved(false) });
          }}
        >
          Remove test item
        </Button>
      ) : null}
      <p>Long content: {"A long address and customer message. ".repeat(12)}</p>
      <PagedTable
        headers={["Booking", "Amount", "Status"]}
        items={[["Example booking with a long title", "£123.00", "Confirmed"]]}
        renderRow={(row) => (
          <tr key={row[0]}>
            {row.map((cell) => (
              <td className="p-4" key={cell}>
                {cell}
              </td>
            ))}
          </tr>
        )}
      />
      <div
        data-booking-footer
        className="fixed inset-x-0 bottom-0 flex justify-between border-t bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <span>£123.00</span>
        <Button>Next</Button>
      </div>
      {sheet ? (
        <AppModal title="Review sheet" onClose={() => setSheet(false)}>
          <AddressAutocompleteInput
            apiKey="fixture-only"
            id="sheet-address"
            label="Sheet address"
            value={sheetAddress}
            onQueryChange={setSheetAddress}
            onPlaceSelected={(place) =>
              setSelected(place.properties.formatted ?? "Selected")
            }
          />
          <label className="block py-4">
            Name
            <input className="mt-2 w-full rounded border p-3 text-base" />
          </label>
          <p>{"Scrollable sheet content. ".repeat(80)}</p>
          <Button onClick={() => setSheet(false)}>Done</Button>
        </AppModal>
      ) : null}
    </main>
  );
}

export function CleanerPayReviewFixture() {
  return (
    <main className="mx-auto max-w-xl p-4">
      <CleanerPayPanel
        bookingId="deep-clean-fixture"
        canChange
        cleanerPence={3700}
        fixedPayments={[]}
        isRecurring
        locked={null}
        paidHours={2}
        pay={cleanerHourlyPay({
          addOnIds: ["cleaning_products", "cleaning_equipment"],
          hourlyRatePence: 1500,
          serviceType: "deep_clean",
        })}
        teamSize={1}
      />
    </main>
  );
}

export function BookingChatReviewFixture() {
  return (
    <main className="mx-auto max-w-xl px-3 pb-24 pt-24">
      <Chat
        bookingId="booking-chat-fixture"
        currentUserId="cleaner"
        initialMessages={Array.from({ length: 20 }, (_, index) => ({
          booking_id: "booking-chat-fixture",
          content: `Cleaning visit message ${index + 1}`,
          created_at: "2026-12-12T10:00:00Z",
          id: `message-${index + 1}`,
          is_read: true,
          receiver_id: "cleaner",
          sender_id: "customer",
        }))}
        names={{ customer: "Customer" }}
        peerLabel="Customer"
        subtitle="Deep Cleaning · 12 Dec"
      />
    </main>
  );
}
