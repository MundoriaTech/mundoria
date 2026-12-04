"use client";

import { Minus, Plus } from "lucide-react";

const ROOM_COUNT_OPTIONS = [0, 1, 2, 3, 4, 5, 6];

export function RoomCountStepper({
  label,
  onChange,
  unitPlural,
  unitSingular,
  value,
}: {
  label: string;
  onChange: (value: number) => void;
  unitPlural: string;
  unitSingular: string;
  value: number | null;
}) {
  const min = ROOM_COUNT_OPTIONS[0];
  const max = ROOM_COUNT_OPTIONS[ROOM_COUNT_OPTIONS.length - 1]!;
  const set = value != null;

  return (
    <div className="grid min-w-0 grid-rows-[auto_auto] gap-2">
      <p className="text-sm font-medium text-[#291845]">{label}</p>
      <div className="flex h-11 min-w-0 items-center justify-between gap-1.5 sm:gap-3">
        <button
          aria-label={`Decrease ${label.toLowerCase()}`}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-[#1c133b] bg-[#f9f6ef] text-[#1c133b] transition touch-manipulation hover:bg-[#1c133b] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          disabled={set && value <= min}
          onClick={() => {
            if (!set) onChange(min);
            else onChange(Math.max(min, value - 1));
          }}
          type="button"
        >
          <Minus className="h-4 w-4" strokeWidth={2.5} />
        </button>
        <div className="min-w-0 flex-1 px-0.5 text-center">
          <p className="text-base font-semibold leading-none tabular-nums text-[#291845] sm:text-lg">
            {!set ? "-" : value === 6 ? "6+" : value}
          </p>
          <p className="mt-0.5 truncate text-[11px] font-medium text-[#6f6a82] sm:text-xs">
            {!set ? unitPlural : value === 1 ? unitSingular : unitPlural}
          </p>
        </div>
        <button
          aria-label={`Increase ${label.toLowerCase()}`}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-[#1c133b] bg-[#f9f6ef] text-[#1c133b] transition touch-manipulation hover:bg-[#1c133b] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          disabled={set && value >= max}
          onClick={() => {
            if (!set) onChange(Math.min(max, 1));
            else onChange(Math.min(max, value + 1));
          }}
          type="button"
        >
          <Plus className="h-4 w-4" strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );
}
