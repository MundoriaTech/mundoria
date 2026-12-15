"use client";

import { useEffect, useId, useRef } from "react";

import { BookingCalendar } from "@/components/customer/booking-calendar";
import { formatBookingDate } from "@/lib/customer/booking-flow";
import { customVisitDateIssue, customVisitDates, MAX_CUSTOM_FUTURE_VISITS, type CustomVisitSchedule } from "@/lib/bookings/custom-visit-dates";

const dateFormat = { weekday: "short", day: "numeric", month: "short" } satisfies Intl.DateTimeFormatOptions;

export function RecurringBookingCalendar({
  draft,
  focusOnOpen = false,
  disabled,
  minDate,
  onFirstDateChange,
  onChange,
}: {
  draft: CustomVisitSchedule;
  focusOnOpen?: boolean;
  disabled?: boolean;
  minDate?: string;
  onFirstDateChange?: (date: string) => void;
  onChange: (dates: string[]) => void;
}) {
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!focusOnOpen) return;
    heading.current?.focus();
  }, [focusOnOpen]);
  const firstDate = draft.scheduledDate;
  const chosen = customVisitDates(draft);
  const issue = chosen.length ? customVisitDateIssue(draft) : null;

  function select(dates: string[]) {
    if (!firstDate) {
      onFirstDateChange?.(dates[0] ?? "");
    } else if (dates.includes(firstDate)) {
      onChange(dates.filter(date => date !== firstDate));
    } else {
      onFirstDateChange?.("");
    }
  }

  return (
    <section aria-labelledby={titleId}>
      <h3 id={titleId} ref={heading} tabIndex={-1} className="scroll-mt-24 text-base font-semibold text-[#1c133b]">Visit dates</h3>
      <p className="mt-1 text-sm leading-6 text-[#5a5470]">
        {firstDate
          ? "Pick each later visit on the calendar. Select a highlighted date again to remove it."
          : "Choose your first visit date."}
      </p>
      <BookingCalendar
        className="mt-3"
        disabled={disabled}
        lockPrimaryDate={!onFirstDateChange}
        minDate={firstDate || minDate}
        maxSelections={firstDate ? MAX_CUSTOM_FUTURE_VISITS + 1 : undefined}
        mode={firstDate ? "multi" : "single"}
        primaryDate={firstDate || undefined}
        selectedDates={firstDate ? [firstDate, ...chosen] : undefined}
        onChange={select}
      />
      {firstDate ? (
        <>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-xs font-medium text-[#5a5470]">
            <span className="inline-flex items-center gap-2">
              <span aria-hidden className="h-3 w-3 rounded-sm bg-[#c79c66]" /> First visit · {formatBookingDate(firstDate, dateFormat)}
            </span>
            <span className="inline-flex items-center gap-2">
              <span aria-hidden className="h-3 w-3 rounded-sm bg-[#6a45b8]" /> Later visits
            </span>
          </div>
          <p className="mt-3 text-sm text-[#5a5470]" aria-live="polite">
            {chosen.length
              ? chosen.map(date => formatBookingDate(date, dateFormat)).join(", ")
              : "Select at least one later visit to book custom dates."}
          </p>
        </>
      ) : null}
      {issue ? <p className="mt-2 text-sm text-[#9a3412]" role="alert">{issue}</p> : null}
    </section>
  );
}
