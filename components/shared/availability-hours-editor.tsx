"use client";

import { SimpleSelect } from "@/components/ui/select";
import { RoundCheckbox } from "@/components/ui/round-checkbox";
import {
  AVAILABILITY_DAY_NAMES,
  availabilityDayIssue,
  availabilityTimeOptions,
  shortTime,
  type AvailabilityDay,
} from "@/lib/cleaner/availability-hours";
import { cn } from "@/lib/utils";

const TIME_OPTIONS = availabilityTimeOptions().map((value) => ({ label: value, value }));

/** One row per day: tick the day, then choose when it starts and finishes. */
export function AvailabilityHoursEditor({
  days,
  disabled = false,
  onChange,
}: {
  days: AvailabilityDay[];
  disabled?: boolean;
  onChange: (days: AvailabilityDay[]) => void;
}) {
  function patch(index: number, change: Partial<AvailabilityDay>) {
    const next = [...days];
    next[index] = { ...next[index]!, ...change };
    onChange(next);
  }

  return (
    <div className="flex flex-col gap-3">
      {days.map((day, index) => {
        const name = AVAILABILITY_DAY_NAMES[day.day_of_week] ?? `Day ${day.day_of_week}`;
        const issue = availabilityDayIssue(day);
        return (
          <div
            className="flex flex-col gap-3 rounded-[14px] bg-[#F3F4F6] px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            key={day.day_of_week}
          >
            <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-3">
              <RoundCheckbox
                checked={day.is_available}
                disabled={disabled}
                onChange={(event) => patch(index, { is_available: event.target.checked })}
              />
              <span className="text-[15px] font-semibold text-[#1E1848]">{name}</span>
            </label>
            {day.is_available ? (
              <div className="flex flex-col gap-1.5 sm:items-end">
                <div className="flex items-center gap-2">
                  <SimpleSelect
                    aria-label={`${name} start time`}
                    className="w-[7.75rem] tabular-nums"
                    disabled={disabled}
                    onChange={(value) => patch(index, { start_time: value })}
                    options={TIME_OPTIONS}
                    size="sm"
                    value={shortTime(day.start_time)}
                  />
                  <span className="text-[13px] text-[#6B6B70]">to</span>
                  <SimpleSelect
                    aria-label={`${name} finish time`}
                    className="w-[7.75rem] tabular-nums"
                    disabled={disabled}
                    onChange={(value) => patch(index, { end_time: value })}
                    options={TIME_OPTIONS}
                    size="sm"
                    value={shortTime(day.end_time)}
                  />
                </div>
                {issue ? (
                  <p className="m-0 text-[12.5px] font-medium text-[#b42318]" role="alert">{issue}</p>
                ) : null}
              </div>
            ) : (
              <span className={cn("text-[13px] text-[#A9A3BD]")}>Not working</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
