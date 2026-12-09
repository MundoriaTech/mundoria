"use client";

import { useState } from "react";

/** Page through an in-memory list (newest first), `size` rows at a time. */
export function usePagedList<T>(items: T[], size = 10) {
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(page, pageCount);
  const start = (current - 1) * size;
  return {
    page: current,
    pageCount,
    rows: items.slice(start, start + size),
    setPage,
    from: items.length ? start + 1 : 0,
    to: Math.min(items.length, start + size),
    total: items.length,
  };
}

export function ListPager({
  from,
  page,
  pageCount,
  setPage,
  to,
  total,
}: {
  from: number;
  page: number;
  pageCount: number;
  setPage: (page: number) => void;
  to: number;
  total: number;
}) {
  if (pageCount <= 1) return null;
  const button =
    "inline-flex min-h-9 items-center rounded-full border border-[#EDEAF5] bg-white px-3.5 text-sm font-semibold text-[#524096] transition hover:border-[#524096] disabled:pointer-events-none disabled:opacity-40";
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
      <span className="text-muted-foreground">
        {from}–{to} of {total}
      </span>
      <div className="flex items-center gap-2">
        <button className={button} disabled={page <= 1} onClick={() => setPage(page - 1)} type="button">
          Newer
        </button>
        <span className="text-muted-foreground tabular-nums">
          Page {page} of {pageCount}
        </span>
        <button className={button} disabled={page >= pageCount} onClick={() => setPage(page + 1)} type="button">
          Older
        </button>
      </div>
    </div>
  );
}
