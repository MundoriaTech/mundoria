"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ActionError } from "@/components/shared/action-error";
import { AppModal } from "@/components/shared/app-modal";
import { DatePickerField } from "@/components/shared/date-picker-field";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RoundCheckbox } from "@/components/ui/round-checkbox";
import { SimpleSelect } from "@/components/ui/select";

const NO_CLEANER_REASON = "No cleaner was available for this time.";

export function ReinstateBooking({
  bookingId,
  cancellationReason,
  cleaners,
  isRecurring,
  scheduledDate,
  scheduledStartTime,
}: {
  bookingId: string;
  cancellationReason: string | null;
  cleaners: { id: string; full_name: string }[];
  isRecurring: boolean;
  scheduledDate: string;
  scheduledStartTime: string;
}) {
  const router = useRouter();
  const { confirm, success } = useFeedback();
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"series" | "visit">("visit");
  const [mode, setMode] = useState<"assign" | "matching">("matching");
  const [cleanerId, setCleanerId] = useState("");
  const [date, setDate] = useState(scheduledDate);
  const [time, setTime] = useState(String(scheduledStartTime).slice(0, 5));
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const visitPassed =
    new Date(`${scheduledDate}T${String(scheduledStartTime).slice(0, 5)}:00`).getTime() <=
    Date.now();
  const canSubmit =
    note.trim().length >= 3 &&
    (mode === "matching" || Boolean(cleanerId)) &&
    (!visitPassed || Boolean(date));

  async function submit() {
    const ok = await confirm({
      action: "Reinstate booking",
      description:
        scope === "series" && isRecurring
          ? "This visit and every later visit cancelled with it will go back on, and the customer will be told. Visits whose dates have passed stay cancelled."
          : "This visit will go back on and the customer will be told.",
      title: "Bring this booking back?",
    });
    if (!ok) return;
    setBusy(true);
    setMessage("");
    const response = await fetch(`/api/admin/bookings/${bookingId}`, {
      body: JSON.stringify({
        action: "reinstate",
        assignCleanerId: mode === "assign" ? cleanerId || null : null,
        newDate: visitPassed ? date || null : null,
        newTime: visitPassed ? time || null : null,
        note: note.trim(),
        scope,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json().catch(() => ({}))) as {
      error?: string;
      reinstated?: Array<{ date: string; id: string }>;
      skipped?: Array<{ date: string; reason: string }>;
    };
    setBusy(false);
    if (!response.ok) {
      setMessage(result.error ?? "Couldn't reinstate this booking.");
      return;
    }
    const count = result.reinstated?.length ?? 1;
    const skippedNote = result.skipped?.length
      ? ` ${result.skipped.length} visit${result.skipped.length > 1 ? "s" : ""} stayed cancelled (${result.skipped[0]?.reason})`
      : "";
    setOpen(false);
    success({
      kind: "updated",
      note: `${count} visit${count > 1 ? "s" : ""} back on. The customer has been told.${skippedNote}`,
      title: "Booking reinstated",
    });
    router.refresh();
  }

  return (
    <section className="rounded-xl border bg-card p-5">
      <h2 className="font-semibold">Reinstate booking</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Bring this cancelled visit back. It goes back into matching (or to a
        cleaner you choose), the cancellation is cleared, and the customer is
        told it&apos;s back on. Nothing is charged by reinstating.
      </p>
      {cancellationReason === NO_CLEANER_REASON ? (
        <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          This visit already failed to find a cleaner once. Assign a cleaner
          below if you can, rather than sending it back to matching.
        </p>
      ) : null}
      <Button className="mt-4 min-h-11 w-full" onClick={() => setOpen(true)}>
        Reinstate booking…
      </Button>

      {open ? (
        <AppModal
          description={
            visitPassed
              ? "This visit's date has passed, so pick a new date and time for it."
              : "The customer gets an email and an in-app message saying the booking is back on."
          }
          dismissOnOverlay={!busy}
          onClose={() => setOpen(false)}
          title="Reinstate booking"
        >
          <div className="mt-4 space-y-4">
            {isRecurring ? (
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold">Which visits come back?</legend>
                <label className="flex items-start gap-2 text-sm">
                  <RoundCheckbox
                    checked={scope === "visit"}
                    onChange={() => setScope("visit")}
                  />
                  <span>
                    <b>This visit only</b>
                    <span className="block text-muted-foreground">
                      Later visits in the series stay cancelled.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2 text-sm">
                  <RoundCheckbox
                    checked={scope === "series"}
                    onChange={() => setScope("series")}
                  />
                  <span>
                    <b>This and future visits in the series</b>
                    <span className="block text-muted-foreground">
                      Every later visit cancelled at the same time comes back too.
                    </span>
                  </span>
                </label>
              </fieldset>
            ) : null}

            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">Who cleans?</legend>
              <label className="flex items-start gap-2 text-sm">
                <RoundCheckbox
                  checked={mode === "matching"}
                  onChange={() => setMode("matching")}
                />
                <span>
                  <b>Find a cleaner (matching)</b>
                  <span className="block text-muted-foreground">
                    The visit goes back into matching straight away.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <RoundCheckbox
                  checked={mode === "assign"}
                  onChange={() => setMode("assign")}
                />
                <span>
                  <b>Offer it to a cleaner</b>
                  <span className="block text-muted-foreground">
                    They get an offer to accept — they aren&apos;t booked silently.
                  </span>
                </span>
              </label>
              {mode === "assign" ? (
                <SimpleSelect
                  aria-label="Cleaner"
                  className="h-11 w-full rounded-md border-[#e8e8eb] text-[#1c133b]"
                  onChange={setCleanerId}
                  options={cleaners.map((cleaner) => ({
                    label: cleaner.full_name,
                    value: cleaner.id,
                  }))}
                  placeholder="Select cleaner"
                  value={cleanerId}
                />
              ) : null}
            </fieldset>

            {visitPassed ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="mb-1.5 text-sm font-semibold">New date</p>
                  <DatePickerField onChange={setDate} value={date} />
                </div>
                <div>
                  <p className="mb-1.5 text-sm font-semibold">New time</p>
                  <Input
                    className="min-h-11"
                    onChange={(event) => setTime(event.target.value)}
                    type="time"
                    value={time}
                  />
                </div>
              </div>
            ) : null}

            <div>
              <p className="mb-1.5 text-sm font-semibold">Audit note (required)</p>
              <Input
                onChange={(event) => setNote(event.target.value)}
                placeholder="e.g. Customer agreed by phone to bring the booking back"
                value={note}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                The original cancellation reason is kept in the audit trail.
              </p>
            </div>

            {message ? (
              <ActionError message={message} title="Couldn’t reinstate this booking" />
            ) : null}

            <div className="flex gap-2">
              <Button
                className="min-h-11 flex-1"
                disabled={!canSubmit || busy}
                onClick={() => void submit()}
              >
                {busy ? "Reinstating…" : "Reinstate"}
              </Button>
              <Button
                className="min-h-11"
                disabled={busy}
                onClick={() => setOpen(false)}
                variant="outline"
              >
                Cancel
              </Button>
            </div>
          </div>
        </AppModal>
      ) : null}
    </section>
  );
}
