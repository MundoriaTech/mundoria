"use client";

import { useState } from "react";

/** Month picker and download link for the accountant pack. */
export function AccountantPackDownload({ months }: { months: Array<{ key: string; label: string }> }) {
  // Default to the last full month: that's the one the accountant asks for.
  const [month, setMonth] = useState(months[1]?.key ?? months[0]?.key ?? "");
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <select
        aria-label="Month"
        className="h-9 rounded-md border bg-white px-3 text-sm"
        onChange={(event) => setMonth(event.target.value)}
        value={month}
      >
        {months.map((item) => (
          <option key={item.key} value={item.key}>
            {item.label}
          </option>
        ))}
      </select>
      <a
        className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
        download
        href={`/api/admin/finance/pack?month=${month}`}
      >
        Download pack
      </a>
    </div>
  );
}
