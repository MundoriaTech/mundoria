"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { BookingCalendar } from "@/components/customer/booking-calendar";
import { ActionError } from "@/components/shared/action-error";
import { AppModal } from "@/components/shared/app-modal";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CustomSeriesDates as SeriesDates } from "@/lib/admin/custom-series-dates";
import { MAX_CUSTOM_FUTURE_VISITS } from "@/lib/bookings/custom-visit-dates";
import { formatBookingDate } from "@/lib/customer/booking-flow";

function dateList(dates: string[]) {
  return dates.map(date => formatBookingDate(date, { day: "numeric", month: "short", year: "numeric" })).join(", ");
}

export function CustomSeriesDates({ rootId, startOpen }: { rootId: string; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <>
      <Button onClick={() => setOpen(true)} type="button" variant="outline">
        Edit custom visit dates
      </Button>
      {open ? <CustomSeriesDatesDialog rootId={rootId} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function CustomSeriesDatesDialog({ rootId, onClose }: { rootId: string; onClose: () => void }) {
  const endpoint = `/api/admin/recurring-plans/${rootId}/custom-dates`;
  const router = useRouter();
  const { success } = useFeedback();
  const [state, setState] = useState<SeriesDates | null>(null);
  const [dates, setDates] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const request = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, { signal: request.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Couldn’t load visit dates.");
        setState(data);
        setDates(data.editableDates);
      } catch (failure) {
        if (!request.signal.aborted) {
          setError(failure instanceof Error ? failure.message : "Couldn’t load visit dates.");
        }
      }
    }
    void load();
    return () => request.abort();
  }, [endpoint]);

  async function save() {
    if (!state || saving || stale) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dates, reason, revision: state.revision }),
      });
      const data = await response.json();
      if (!response.ok) {
        setStale(response.status === 409);
        throw new Error(data.error ?? "Couldn’t save the visit dates.");
      }
      onClose();
      success({ kind: "saved", title: "Visit dates updated", note: "The customer can see the updated schedule in their bookings." });
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t save the visit dates.");
    } finally {
      setSaving(false);
    }
  }

  const added = state ? dates.filter(date => !state.editableDates.includes(date)) : [];
  const removed = state ? state.editableDates.filter(date => !dates.includes(date)) : [];
  const lockedFuture = state?.lockedDates.filter(date => date >= state.minDate) ?? [];
  const selected = [...dates, ...lockedFuture].sort();
  const canSave = Boolean(state && !stale && (dates.length || lockedFuture.length) &&
    dates.length <= MAX_CUSTOM_FUTURE_VISITS && reason.trim().length >= 3 &&
    (state.pattern !== "custom" || added.length || removed.length));

  return (
    <AppModal
      className="max-w-xl"
      closeDisabled={saving}
      description="Choose the dates for upcoming visits in this regular cleaning plan."
      dismissOnOverlay={false}
      onClose={onClose}
      title="Custom visit dates"
    >
      {error ? <div className="mt-4"><ActionError message={error} title="Couldn’t update visit dates" /></div> : null}
      {!state && !error ? <p className="mt-4 text-sm text-muted-foreground" role="status">Loading visit dates…</p> : null}
      {state ? (
        <div className="mt-4 space-y-4">
          {state.pattern !== "custom" ? (
            <p className="text-sm text-muted-foreground">
              Saving switches this {state.pattern} plan to the chosen dates.
            </p>
          ) : null}
          <p className="text-sm text-muted-foreground">
            New visits start at {state.startTime} and use the plan’s repeat-visit pricing.
            Select a highlighted date again to remove an unassigned, unpaid visit.
          </p>
          <BookingCalendar
            className="mx-auto w-full border-[#e8e8eb]"
            disabled={saving || stale}
            isDateUnavailable={date => Boolean(state.pauseStartsOn && state.pauseEndsOn &&
              date >= state.pauseStartsOn && date <= state.pauseEndsOn && !state.editableDates.includes(date))}
            lockedDates={lockedFuture}
            maxSelections={MAX_CUSTOM_FUTURE_VISITS + lockedFuture.length}
            minDate={state.minDate}
            mode="multi"
            onChange={selection => setDates(selection.filter(date => !lockedFuture.includes(date)))}
            selectedDates={selected}
            showYearNavigation
          />
          {state.lockedDates.length ? (
            <p className="text-sm text-muted-foreground">
              These visits stay scheduled on {dateList(state.lockedDates)}. Open a visit to manage it individually.
            </p>
          ) : null}
          <div aria-live="polite" className="space-y-1 text-sm">
            {added.length ? <p><strong>Dates to add</strong> {dateList(added)}</p> : null}
            {removed.length ? <p><strong>Dates to cancel</strong> {dateList(removed)}</p> : null}
            {!selected.length ? <p className="text-muted-foreground">Keep or add at least one future visit.</p> : null}
          </div>
          <label className="block space-y-2 text-sm font-medium">
            <span>Reason for the change</span>
            <Input disabled={saving || stale} maxLength={500} onChange={event => setReason(event.target.value)} value={reason} />
          </label>
          <div className="flex justify-end gap-3">
            <Button disabled={saving} onClick={onClose} type="button" variant="outline">Close</Button>
            <Button disabled={saving || !canSave} onClick={() => void save()} type="button">
              {saving ? "Saving…" : "Save custom dates"}
            </Button>
          </div>
        </div>
      ) : null}
    </AppModal>
  );
}
