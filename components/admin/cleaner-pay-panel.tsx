"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { ActionError } from "@/components/shared/action-error";
import { AppModal } from "@/components/shared/app-modal";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  CLEANER_RATE_MAX_PENCE,
  CLEANER_RATE_MIN_PENCE,
  type cleanerHourlyPay,
} from "@/lib/payments/cleaner-pay";

function money(pence: number) {
  return `£${(pence / 100).toFixed(2)}`;
}

function hoursLabel(hours: number) {
  return `${Number(hours.toFixed(2))}h`;
}

type PayBreakdown = ReturnType<typeof cleanerHourlyPay>;

function PayRates({
  pay,
  base,
}: {
  pay: PayBreakdown;
  base: number | null;
}) {
  const rows = [
    { label: "Base rate", value: base, empty: "Enter a rate" },
    { label: "Cleaning products", value: pay.products || null, empty: "Not booked" },
    { label: "Cleaning equipment", value: pay.equipment || null, empty: "Not booked" },
  ];
  const total = base === null ? null : base + pay.products + pay.equipment;
  return (
    <dl className="space-y-2 text-sm">
      {rows.map(({ label, value, empty }) => (
        <div className="flex justify-between gap-4" key={label}>
          <dt>{label}</dt>
          <dd className="shrink-0 tabular-nums">{value === null ? empty : `${money(value)}/h`}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-4 border-t pt-2 font-semibold">
        <dt>Total hourly pay</dt>
        <dd className="shrink-0 tabular-nums">{total === null ? "–" : `${money(total)}/h`}</dd>
      </div>
    </dl>
  );
}

export function CleanerPayPanel({
  bookingId,
  canChange,
  cleanerPence,
  extraTimePence = 0,
  fixedPayments,
  isRecurring,
  locked,
  paidHours,
  pay,
  teamSize,
}: {
  bookingId: string;
  canChange: boolean;
  cleanerPence: number;
  extraTimePence?: number;
  fixedPayments: number[];
  isRecurring: boolean;
  locked: string | null;
  paidHours: number;
  pay: PayBreakdown;
  teamSize: number;
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const inputId = useId();
  const noteId = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [scope, setScope] = useState<"visit" | "future">("visit");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const entered = Math.round(Number(value) * 100);
  const validRate =
    /^\d{1,3}(\.\d{0,2})?$/.test(value) &&
    entered >= CLEANER_RATE_MIN_PENCE &&
    entered <= CLEANER_RATE_MAX_PENCE;
  const previewRate = entered + pay.products + pay.equipment;
  const previewPence = Math.round(paidHours * previewRate);
  const currentBreakdownMatches = Math.round(paidHours * pay.total) === cleanerPence;

  function startEditing() {
    setValue((pay.base / 100).toFixed(2));
    setScope("visit");
    setNote("");
    setMessage("");
    setOpen(true);
  }

  async function save() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/admin/bookings/${bookingId}`, {
        body: JSON.stringify({
          action: "set_cleaner_rate",
          cleanerRatePence: entered === pay.standard ? null : entered,
          note: note.trim(),
          rateScope: isRecurring ? scope : "visit",
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
        skippedFixed?: number;
        skippedPaid?: number;
        updated?: unknown[];
      };
      if (!response.ok) {
        setMessage(result.error ?? "Couldn't change the cleaner's pay.");
        return;
      }
      const count = result.updated?.length ?? 1;
      const skipped = (result.skippedPaid ?? 0) + (result.skippedFixed ?? 0);
      const visitLabel = count === 1 ? "visit" : "visits";
      const skippedNote = skipped
        ? ` Skipped ${skipped} ${skipped === 1 ? "visit" : "visits"} with captured, scheduled or fixed pay.`
        : "";
      setOpen(false);
      success({
        kind: "updated",
        note: `${count} ${visitLabel} updated.${skippedNote}`,
        title: "Cleaner pay changed",
      });
      router.refresh();
    } catch {
      setMessage("Couldn't save the rate. Reload the booking before trying again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Cleaner pay</h2>
        {!fixedPayments.length && currentBreakdownMatches ? (
          <span className="rounded-full bg-[#f3f0fa] px-2 py-0.5 text-xs font-medium text-[#5a5470]">
            {pay.base === pay.standard ? "Standard base rate" : "Custom base rate"}
          </span>
        ) : null}
      </div>
      <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight">
        {fixedPayments.length ? fixedPayments.map(money).join(" · ") : money(cleanerPence + extraTimePence)}
      </p>
      {!fixedPayments.length && extraTimePence > 0 ? (
        <p className="mt-0.5 text-sm text-muted-foreground">
          {money(cleanerPence)} booked pay + {money(extraTimePence)} approved extra time
        </p>
      ) : null}
      {!fixedPayments.length && currentBreakdownMatches ? (
        <>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {hoursLabel(paidHours)} × {money(pay.total)}/h
            {teamSize > 1 ? ` across ${teamSize} cleaners` : ""}
          </p>
          <div className="mt-4 max-w-sm rounded-lg bg-muted/40 px-3 py-3">
            <PayRates base={pay.base} pay={pay} />
          </div>
        </>
      ) : null}
      {locked ? (
        <p className="mt-3 text-xs text-muted-foreground">{locked}</p>
      ) : canChange ? (
        <Button className="mt-4 min-h-11 w-full sm:w-auto" onClick={startEditing} variant="outline">
          Change cleaner pay…
        </Button>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          Finance or management can change the cleaner&apos;s rate.
        </p>
      )}

      {open ? (
        <AppModal
          closeDisabled={busy}
          description="Set the base hourly rate. Booked products and equipment add their supplements automatically."
          dismissOnOverlay={!busy}
          onClose={() => setOpen(false)}
          title="Change cleaner pay"
        >
          <form className="mt-4 space-y-4" onSubmit={(event) => {
            event.preventDefault();
            if (!busy && validRate && note.trim().length >= 3) void save();
          }}>
            <div>
              <label className="mb-1.5 block text-sm font-semibold" htmlFor={inputId}>Base hourly rate</label>
              <div className="flex flex-wrap items-center gap-2">
                <span aria-hidden="true" className="text-sm font-semibold">£</span>
                <Input
                  className="w-28"
                  disabled={busy}
                  id={inputId}
                  inputMode="decimal"
                  onChange={(event) => setValue(event.target.value.replace(",", "."))}
                  value={value}
                />
                <span className="text-sm text-muted-foreground">per hour</span>
              </div>
              <button
                className="mt-2 rounded text-sm font-medium text-[#524096] underline underline-offset-2"
                disabled={busy}
                onClick={() => setValue((pay.standard / 100).toFixed(2))}
                type="button"
              >
                Use standard base rate of {money(pay.standard)}/h
              </button>
              {!validRate ? (
                <p className="mt-1 text-xs text-muted-foreground">Enter an amount between £1 and £100 with up to two decimal places.</p>
              ) : null}
            </div>

            <div aria-live="polite" className="space-y-3 rounded-lg bg-muted/40 px-3 py-3">
              <PayRates base={validRate ? entered : null} pay={pay} />
              {validRate ? (
                <div className="flex justify-between gap-4 border-t pt-2 text-sm">
                  <div>
                    <p className="font-semibold">{teamSize > 1 ? "Total booked team pay" : "Booked visit pay"}</p>
                    <p className="text-muted-foreground">{hoursLabel(paidHours)} × {money(previewRate)}/h</p>
                  </div>
                  <p className="font-semibold tabular-nums">{money(previewPence)}</p>
                </div>
              ) : null}
            </div>

            {isRecurring ? (
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold">Apply the base rate to</legend>
                <label className="flex items-center gap-2 text-sm">
                  <input checked={scope === "visit"} className="accent-[#524096]" disabled={busy} name="scope" onChange={() => setScope("visit")} type="radio" />
                  This visit only
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input checked={scope === "future"} className="accent-[#524096]" disabled={busy} name="scope" onChange={() => setScope("future")} type="radio" />
                  This and future visits in the series
                </label>
              </fieldset>
            ) : null}

            <div>
              <label className="mb-1.5 block text-sm font-semibold" htmlFor={noteId}>Reason for change (required)</label>
              <Input
                disabled={busy}
                id={noteId}
                onChange={(event) => setNote(event.target.value)}
                value={note}
              />
            </div>

            {message ? (
              <ActionError message={message} title="Couldn’t change the cleaner's pay" />
            ) : null}

            <Button
              className="min-h-11 w-full"
              disabled={busy || !validRate || note.trim().length < 3}
              type="submit"
            >
              {busy ? "Saving…" : "Save cleaner pay"}
            </Button>
          </form>
        </AppModal>
      ) : null}
    </section>
  );
}
