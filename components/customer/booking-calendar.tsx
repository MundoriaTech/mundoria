"use client";

import { useEffect, useState } from "react";

import { isoDateOrEmpty } from "@/lib/customer/booking-flow";
import { cn } from "@/lib/utils";

function toIso(year: number, monthIndex: number, day: number) {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function monthDateFromIso(iso: string) {
  const [year, month] = iso.split("-").map(Number);
  return new Date(year, month - 1, 1, 12);
}

/** Open on the selected day when bookable; otherwise the earliest bookable month. */
function initialViewMonth(earliest: string, seed: string) {
  if (seed && seed >= earliest) return monthDateFromIso(seed);
  return monthDateFromIso(earliest);
}

export function BookingCalendar({
  className,
  disabled: calendarDisabled = false,
  isDateUnavailable,
  lockedDates = [],
  lockPrimaryDate = false,
  maxDate,
  maxSelections,
  minDate,
  primaryDate,
  mode = "single",
  onChange,
  selectedDates,
  selectedDate,
  showYearNavigation = false,
}: {
  className?: string;
  disabled?: boolean;
  isDateUnavailable?: (date: string) => boolean;
  lockedDates?: string[];
  lockPrimaryDate?: boolean;
  maxDate?: string;
  maxSelections?: number;
  primaryDate?: string;
  /** YYYY-MM-DD inclusive lower bound (defaults to today). */
  minDate?: string;
  mode?: "single" | "multi";
  onChange: (dates: string[]) => void;
  /** Multi-select dates (sorted). Used when mode is multi. */
  selectedDates?: string[];
  /** Single selected date. Used when mode is single. */
  selectedDate?: string;
  showYearNavigation?: boolean;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const earliest = minDate ?? today;
  const seed = isoDateOrEmpty(
    mode === "multi" ? selectedDates?.[0] : selectedDate,
  );
  const [viewMonth, setViewMonth] = useState(() =>
    initialViewMonth(earliest, seed),
  );

  // If the 48h lead pushes the floor into the next month, jump the view there
  // instead of showing a fully disabled current month.
  useEffect(() => {
    const viewStart = toIso(viewMonth.getFullYear(), viewMonth.getMonth(), 1);
    const earliestMonthStart = `${earliest.slice(0, 7)}-01`;
    if (viewStart < earliestMonthStart) {
      setViewMonth(monthDateFromIso(earliest));
    }
  }, [earliest, viewMonth]);

  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const monthLabel = viewMonth.toLocaleString("en-GB", {
    month: "long",
    year: "numeric",
  });
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<number | null> = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];

  const selected = new Set(
    mode === "multi"
      ? selectedDates ?? []
      : selectedDate
        ? [selectedDate]
        : [],
  );

  const earliestMonthStart = `${earliest.slice(0, 7)}-01`;
  const viewMonthStart = toIso(year, month, 1);
  const latestMonthStart = maxDate ? `${maxDate.slice(0, 7)}-01` : "9999-12-01";
  const canGoPrev = viewMonthStart > earliestMonthStart;
  const canGoNext = viewMonthStart < latestMonthStart;
  const dateLabel = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  function dayDisabled(iso: string) {
    return calendarDisabled || iso < earliest || Boolean(maxDate && iso > maxDate) ||
      lockedDates.includes(iso) || isDateUnavailable?.(iso) ||
      (lockPrimaryDate && iso === primaryDate) ||
      (maxSelections !== undefined && selected.size >= maxSelections && !selected.has(iso));
  }

  function shiftMonth(delta: number) {
    const next = new Date(year, month + delta, 1);
    const monthStart = toIso(next.getFullYear(), next.getMonth(), 1);
    if (monthStart < earliestMonthStart) return setViewMonth(monthDateFromIso(earliestMonthStart));
    if (next.getFullYear() > 9999 || monthStart > latestMonthStart) {
      return setViewMonth(monthDateFromIso(latestMonthStart));
    }
    setViewMonth(next);
  }

  function pickDay(day: number) {
    const iso = toIso(year, month, day);
    if (dayDisabled(iso)) return;
    if (mode === "single") {
      onChange([iso]);
      return;
    }
    const next = new Set(selected);
    if (next.has(iso)) next.delete(iso);
    else next.add(iso);
    onChange(Array.from(next).sort());
  }

  return (
    <div
      className={cn(
        "max-w-md rounded-2xl border border-transparent bg-white p-4 sm:p-5",
        className,
      )}
    >
      <div className="mb-4 flex items-center justify-between">
        {showYearNavigation ? (
          <button aria-label="Previous year" className="h-11 w-8 shrink-0 rounded-full text-lg disabled:opacity-30"
            disabled={calendarDisabled || !canGoPrev} onClick={() => shiftMonth(-12)} type="button">
            «
          </button>
        ) : null}
        <button
          aria-label="Previous month"
          className={cn(
            "inline-flex h-11 w-11 items-center justify-center rounded-full bg-white text-lg text-[#1c133b] touch-manipulation",
            !canGoPrev && "opacity-30",
          )}
          disabled={calendarDisabled || !canGoPrev}
          onClick={() => shiftMonth(-1)}
          type="button"
        >
          ‹
        </button>
        <p aria-live={showYearNavigation ? "polite" : undefined} className="text-center font-semibold text-[#1c133b]">{monthLabel}</p>
        <button
          aria-label="Next month"
          className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white text-lg text-[#1c133b] touch-manipulation disabled:opacity-30"
          disabled={calendarDisabled || !canGoNext}
          onClick={() => shiftMonth(1)}
          type="button"
        >
          ›
        </button>
        {showYearNavigation ? (
          <button aria-label="Next year" className="h-11 w-8 shrink-0 rounded-full text-lg disabled:opacity-30"
            disabled={calendarDisabled || !canGoNext} onClick={() => shiftMonth(12)} type="button">
            »
          </button>
        ) : null}
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-[#6f6a82]">
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-7 gap-0.5 text-center text-sm sm:gap-1">
        {cells.map((day, index) => {
          if (!day) return <span key={`e-${index}`} />;
          const iso = toIso(year, month, day);
          const disabled = dayDisabled(iso);
          const isSelected = selected.has(iso);
          const isPrimary = isSelected && iso === primaryDate;
          const isLocked = lockedDates.includes(iso);
          const label = dateLabel.format(new Date(year, month, day, 12));
          return (
            <button
              aria-label={isLocked ? `${label}, existing visit` : isPrimary ? `${label}, first visit` : isSelected && primaryDate ? `${label}, later visit` : label}
              aria-pressed={isSelected}
              className={cn(
                "mx-auto flex aspect-square w-full max-w-11 items-center justify-center rounded-full text-[#1c133b] touch-manipulation",
                isPrimary && "bg-[#c79c66] font-bold text-[#1c133b]",
                isLocked && "bg-[#eadff8] font-bold",
                isSelected && !isPrimary && !isLocked && "bg-[#6a45b8] font-bold text-white",
                disabled && !isSelected && "opacity-30",
                !isSelected && !disabled && "hover:bg-[#f4effb]",
              )}
              disabled={disabled}
              key={iso}
              onClick={() => pickDay(day)}
              type="button"
            >
              {day}
            </button>
          );
        })}
      </div>
    </div>
  );
}
