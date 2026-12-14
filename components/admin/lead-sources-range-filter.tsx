"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { cn } from "@/lib/utils";

export type LeadSourcesRangeOption = {
  label: string;
  value: string;
};

export function LeadSourcesRangeFilter({
  basePath = "/admin/lead-sources",
  label = "Lead sources date range",
  options,
  value,
}: {
  basePath?: string;
  label?: string;
  options: LeadSourcesRangeOption[];
  value: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function select(next: string) {
    if (next === value) return;
    const href =
      next === "30" ? basePath : `${basePath}?range=${next}`;
    startTransition(() => {
      router.push(href);
      router.refresh();
    });
  }

  return (
    <div
      aria-busy={pending}
      className={cn("flex flex-wrap gap-2", pending && "opacity-70")}
      role="group"
      aria-label={label}
    >
      {options.map((item) => (
        <button
          className={cn(
            "rounded-full px-3.5 py-1.5 text-sm font-semibold transition",
            item.value === value
              ? "bg-[#524096] text-white"
              : "bg-[#efe9f8] text-[#524096] hover:bg-[#e4daf5]",
          )}
          disabled={pending}
          key={item.value}
          onClick={() => select(item.value)}
          type="button"
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
