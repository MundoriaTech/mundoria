"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ActionError } from "@/components/shared/action-error";
import { AppModal } from "@/components/shared/app-modal";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RoundCheckbox } from "@/components/ui/round-checkbox";

function money(pence: number) {
  return `£${(pence / 100).toFixed(2)}`;
}

function hoursLabel(hours: number) {
  return `${Number(hours.toFixed(2))}h`;
}

/** What the cleaner earns on this booking, and an admin control to change the rate. */
export function CleanerPayPanel({
  bookingId,
  canChange,
  cleanerPence,
  customRatePence,
  isRecurring,
  locked,
  paidHours,
  standardRatePence,
  teamSize,
}: {
  bookingId: string;
  /** Finance / management only. */
  canChange: boolean;
  cleanerPence: number;
  customRatePence: number | null;
  isRecurring: boolean;
  /** Cancelled, or the pay is already in a payout. */
  locked: string | null;
  paidHours: number;
  standardRatePence: number;
  teamSize: number;
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const rate = customRatePence ?? standardRatePence;
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState((rate / 100).toFixed(2));
  const [scope, setScope] = useState<"visit" | "future">("visit");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const entered = Math.round(Number(value) * 100);
  const validRate = Number.isFinite(entered) && entered >= 100 && entered <= 10000;
  const previewPence = validRate ? Math.round(paidHours * entered) : null;

  async function save(ratePence: number | null) {
    setBusy(true);
    setMessage("");
    const response = await fetch(`/api/admin/bookings/${bookingId}`, {
      body: JSON.stringify({
        action: "set_cleaner_rate",
        cleanerRatePence: ratePence,
        note: note.trim(),
        rateScope: isRecurring ? scope : "visit",
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json().catch(() => ({}))) as {
      error?: string;
      skippedPaid?: number;
      updated?: unknown[];
    };
    setBusy(false);
    if (!response.ok) {
      setMessage(result.error ?? "Couldn't change the cleaner's pay.");
      return;
    }
    const count = result.updated?.length ?? 1;
    const skipped = result.skippedPaid
      ? ` ${result.skippedPaid} already-paid visit${result.skippedPaid > 1 ? "s were" : " was"} left as it was.`
      : "";
    setOpen(false);
    success({
      kind: "updated",
      note: `${count} visit${count > 1 ? "s" : ""} updated. The cleaner has been told.${skipped}`,
      title: "Cleaner pay changed",
    });
    router.refresh();
  }

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Cleaner pay</h2>
        <span className="rounded-full bg-[#f3f0fa] px-2 py-0.5 text-xs font-medium text-[#5a5470]">
          {customRatePence != null ? "Custom rate" : "Standard rate"}
        </span>
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight">
        {money(cleanerPence)}
      </p>
      <p className="mt-0.5 text-sm text-muted-foreground">
        {hoursLabel(paidHours)} × {money(rate)}/h
        {teamSize > 1 ? ` across ${teamSize} cleaners` : ""}
        {customRatePence != null ? ` (standard is ${money(standardRatePence)}/h)` : ""}
      </p>
      {locked ? (
        <p className="mt-3 text-xs text-muted-foreground">{locked}</p>
      ) : canChange ? (
        <Button
          className="mt-4 min-h-11 w-full sm:w-auto"
          onClick={() => {
            setValue((rate / 100).toFixed(2));
            setMessage("");
            setOpen(true);
          }}
          variant="outline"
        >
          Change cleaner pay…
        </Button>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          Finance or management can change the cleaner&apos;s rate.
        </p>
      )}

      {open ? (
        <AppModal
          description="Set what the cleaner earns per hour on this booking. The customer's price doesn't change, and the cleaner is notified."
          dismissOnOverlay={!busy}
          onClose={() => setOpen(false)}
          title="Change cleaner pay"
        >
          <div className="mt-4 space-y-4">
            <div>
              <p className="mb-1.5 text-sm font-semibold">Hourly rate</p>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold">£</span>
                <Input
                  className="w-28"
                  inputMode="decimal"
                  onChange={(event) => setValue(event.target.value.replace(/[^0-9.]/g, ""))}
                  value={value}
                />
                <span className="text-sm text-muted-foreground">per hour</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {previewPence != null
                  ? `${hoursLabel(paidHours)} × £${(entered / 100).toFixed(2)} = ${money(previewPence)} for this visit. Extra time is paid at this rate too.`
                  : "Enter a rate between £1 and £100."}
              </p>
            </div>

            {isRecurring ? (
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold">Which visits?</legend>
                <label className="flex items-start gap-2 text-sm">
                  <RoundCheckbox checked={scope === "visit"} onChange={() => setScope("visit")} />
                  <span>
                    <b>This visit only</b>
                    <span className="block text-muted-foreground">
                      Later visits keep their current rate.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2 text-sm">
                  <RoundCheckbox checked={scope === "future"} onChange={() => setScope("future")} />
                  <span>
                    <b>This and future visits</b>
                    <span className="block text-muted-foreground">
                      Upcoming visits, and visits the series creates later, use this rate.
                    </span>
                  </span>
                </label>
              </fieldset>
            ) : null}

            <div>
              <p className="mb-1.5 text-sm font-semibold">Audit note (required)</p>
              <Input
                onChange={(event) => setNote(event.target.value)}
                placeholder="e.g. Hard-to-reach address, agreed £15/h with the cleaner"
                value={note}
              />
            </div>

            {message ? (
              <ActionError message={message} title="Couldn’t change the cleaner's pay" />
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Button
                className="min-h-11 flex-1"
                disabled={busy || !validRate || note.trim().length < 3}
                onClick={() => void save(entered)}
              >
                {busy ? "Saving…" : "Save rate"}
              </Button>
              {customRatePence != null ? (
                <Button
                  className="min-h-11"
                  disabled={busy || note.trim().length < 3}
                  onClick={() => void save(null)}
                  variant="outline"
                >
                  Back to standard {money(standardRatePence)}/h
                </Button>
              ) : null}
            </div>
          </div>
        </AppModal>
      ) : null}
    </section>
  );
}
