"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { DatePickerField } from "@/components/shared/date-picker-field";
import { SimpleSelect } from "@/components/ui/select";
import { SERVICES } from "@/lib/customer/services";
import type { BookingStatus } from "@/types/customer";

const STATUS_OPTIONS: { label: string; value: BookingStatus | "" }[] = [
  { label: "All statuses", value: "" },
  { label: "Pending match", value: "pending_match" },
  { label: "Confirmed", value: "confirmed" },
  { label: "In progress", value: "in_progress" },
  { label: "Completed", value: "completed" },
  { label: "Cancelled", value: "cancelled" },
  { label: "Disputed", value: "disputed" },
  { label: "No show", value: "no_show" },
];

export function DashboardFilters({
  from,
  service = "",
  status = "",
  to,
  zone = "",
}: {
  from: string;
  service?: string;
  status?: string;
  to: string;
  zone?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);
  const [draftService, setDraftService] = useState(service);
  const [draftStatus, setDraftStatus] = useState(status);
  const [draftZone, setDraftZone] = useState(zone);

  function apply(next: {
    from: string;
    service: string;
    status: string;
    to: string;
    zone: string;
  }) {
    const params = new URLSearchParams();
    if (next.from) params.set("from", next.from);
    if (next.to) params.set("to", next.to);
    if (next.service) params.set("service", next.service);
    if (next.status) params.set("status", next.status);
    if (next.zone.trim()) params.set("zone", next.zone.trim());
    const query = params.toString();
    startTransition(() => {
      router.push(query ? `/admin/dashboard?${query}` : "/admin/dashboard");
    });
  }

  function clear() {
    setDraftFrom(from);
    setDraftTo(to);
    setDraftService("");
    setDraftStatus("");
    setDraftZone("");
    apply({ from, service: "", status: "", to, zone: "" });
  }

  const dirty =
    draftFrom !== from ||
    draftTo !== to ||
    draftService !== (service || "") ||
    draftStatus !== (status || "") ||
    draftZone !== (zone || "");

  return (
    <form
      className="flex flex-wrap items-center gap-2.5 rounded-[1.25rem] border border-[#EDEAF5] bg-white p-4 shadow-[0_4px_12px_rgba(82,64,150,0.05)]"
      onSubmit={(event) => {
        event.preventDefault();
        apply({
          from: draftFrom,
          service: draftService,
          status: draftStatus,
          to: draftTo,
          zone: draftZone,
        });
      }}
    >
      <div
        className="flex h-[46px] shrink-0 items-center gap-2 rounded-full bg-white px-[14px] text-[13.5px] text-[#5F5F66]"
        style={{ border: "1.5px solid #E1E1EA" }}
      >
        From
        <DatePickerField bare onChange={setDraftFrom} placeholder="Any" value={draftFrom} />
      </div>
      <div
        className="flex h-[46px] shrink-0 items-center gap-2 rounded-full bg-white px-[14px] text-[13.5px] text-[#5F5F66]"
        style={{ border: "1.5px solid #E1E1EA" }}
      >
        To
        <DatePickerField
          bare
          min={draftFrom || undefined}
          onChange={setDraftTo}
          placeholder="Any"
          value={draftTo}
        />
      </div>
      <SimpleSelect
        aria-label="Service"
        className="h-[46px] w-auto min-w-[10rem] shrink-0 rounded-full border-[1.5px] border-[#E1E1EA] px-4 text-[14.5px] font-semibold text-[#3D335F]"
        emptyLabel="All services"
        onChange={setDraftService}
        options={SERVICES.map((item) => ({ label: item.label, value: item.value }))}
        value={draftService}
      />
      <SimpleSelect
        aria-label="Status"
        className="h-[46px] w-auto min-w-[10rem] shrink-0 rounded-full border-[1.5px] border-[#E1E1EA] px-4 text-[14.5px] font-semibold text-[#3D335F]"
        emptyLabel="All statuses"
        onChange={setDraftStatus}
        options={STATUS_OPTIONS.filter((item) => item.value).map((item) => ({
          label: item.label,
          value: item.value,
        }))}
        value={draftStatus}
      />
      <label
        className="flex h-[46px] shrink-0 items-center rounded-full bg-white px-[14px]"
        style={{ width: "150px", border: "1.5px solid #E1E1EA" }}
      >
        <input
          className="w-full border-none bg-transparent text-[14.5px] text-black outline-none placeholder:text-[#8A8A8A]"
          onChange={(event) => setDraftZone(event.target.value)}
          placeholder="Zone prefix"
          value={draftZone}
        />
      </label>
      <button
        className="inline-flex h-[46px] shrink-0 items-center justify-center rounded-full bg-[#524096] px-5 text-[14.5px] font-semibold text-white transition hover:bg-[#45357F] disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Updating…" : "Apply"}
      </button>
      {(dirty || service || status || zone) && (
        <button
          className="shrink-0 text-[14.5px] font-semibold text-[#524096] underline disabled:opacity-60"
          disabled={pending}
          onClick={clear}
          style={{ background: "none", border: "none", cursor: "pointer" }}
          type="button"
        >
          Reset
        </button>
      )}
    </form>
  );
}
