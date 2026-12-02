"use client";

import { useState } from "react";

import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DocumentSettings } from "@/lib/finance-docs/settings";

/** Company details, VAT and supply model for invoices and statements. */
export function DocumentSettingsForm({ initial }: { initial: DocumentSettings }) {
  const { error: showError, success } = useFeedback();
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof DocumentSettings>(key: K, next: DocumentSettings[K]) =>
    setValue((prev) => ({ ...prev, [key]: next }));

  async function save() {
    setSaving(true);
    const response = await fetch("/api/admin/settings/documents", {
      body: JSON.stringify(value),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json().catch(() => ({}))) as { error?: string };
    setSaving(false);
    if (!response.ok) {
      showError({ description: result.error ?? "Try again.", title: "Details not saved" });
      return;
    }
    success({ kind: "done", note: "Documents issued from now on use these details. Issued ones never change.", title: "Saved" });
  }

  const label = "text-sm font-medium text-[#1E1848]";
  const hint = "mt-1 text-xs text-[#6f6a82]";
  return (
    <section
      className="rounded-[1.25rem] border border-[#EDEAF5] bg-white p-4 shadow-[0_4px_12px_rgba(82,64,150,0.05)] sm:p-6"
      id="documents"
    >
      <h2 className="text-lg font-semibold text-[#1E1848]">Invoices: company and VAT details</h2>
      <p className="mt-1 max-w-2xl text-sm text-[#5a5470]">
        Printed on customer invoices, settlement statements, commission invoices and credit notes. Changes apply to
        documents issued afterwards; issued documents never change.
      </p>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={label}>Registered company name</span>
          <Input className="mt-1" onChange={(event) => set("company_name", event.target.value)} value={value.company_name} />
        </label>
        <label className="block">
          <span className={label}>Company number</span>
          <Input className="mt-1" onChange={(event) => set("company_number", event.target.value)} placeholder="e.g. 12345678" value={value.company_number} />
        </label>
        <label className="block sm:col-span-2">
          <span className={label}>Registered office address</span>
          <Input className="mt-1" onChange={(event) => set("registered_office", event.target.value)} value={value.registered_office} />
          <p className={hint}>Shown instead of cleaners&apos; own addresses (they appear as &quot;c/o&quot; this address).</p>
        </label>
        <label className="block">
          <span className={label}>Email on documents</span>
          <Input className="mt-1" onChange={(event) => set("support_email", event.target.value)} type="email" value={value.support_email} />
        </label>
        <label className="block">
          <span className={label}>Issue documents for payments from</span>
          <Input className="mt-1" onChange={(event) => set("documents_from", event.target.value)} type="date" value={value.documents_from} />
          <p className={hint}>Bookings paid before this date get no new documents.</p>
        </label>
      </div>

      <h3 className="mt-7 font-semibold text-[#1E1848]">VAT</h3>
      <div className="mt-3 grid gap-4 sm:grid-cols-3">
        <label className="block">
          <span className={label}>VAT number</span>
          <Input className="mt-1" onChange={(event) => set("vat_number", event.target.value.toUpperCase())} placeholder="GB123456789" value={value.vat_number} />
        </label>
        <label className="block">
          <span className={label}>VAT applies from</span>
          <Input className="mt-1" onChange={(event) => set("vat_from", event.target.value)} type="date" value={value.vat_from} />
          <p className={hint}>Your registration date from HMRC.</p>
        </label>
        <label className="block">
          <span className={label}>VAT rate (%)</span>
          <Input
            className="mt-1"
            max={50}
            min={0}
            onChange={(event) => set("vat_rate_percent", Number(event.target.value))}
            step="0.5"
            type="number"
            value={value.vat_rate_percent}
          />
        </label>
      </div>
      <p className={hint}>
        Leave the number empty until it arrives: documents then show no VAT. Once both the number and the date are set,
        documents issued from that date show VAT.
      </p>

      <h3 className="mt-7 font-semibold text-[#1E1848]">Who supplies the cleaning</h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {(
          [
            ["agent", "Cleaner (Mundoria as agent)", "Invoice is from the cleaner c/o Mundoria. Mundoria invoices the cleaner its commission, and VAT applies only to that commission."],
            ["principal", "Mundoria (as principal)", "Invoice is from Mundoria and VAT applies to the full price. No commission invoices."],
          ] as const
        ).map(([key, title, body]) => (
          <label
            className={`block cursor-pointer rounded-xl border p-3 ${value.supply_model === key ? "border-primary bg-[#f6f3fd]" : "bg-white"}`}
            key={key}
          >
            <input checked={value.supply_model === key} className="mr-2" name="supply_model" onChange={() => set("supply_model", key)} type="radio" />
            <span className="font-medium text-[#1E1848]">{title}</span>
            <p className="mt-1 text-xs text-[#6f6a82]">{body}</p>
          </label>
        ))}
      </div>
      <p className={hint}>Confirm this with your accountant before changing it.</p>

      <div className="mt-6">
        <Button disabled={saving} onClick={() => void save()}>
          {saving ? "Saving…" : "Save details"}
        </Button>
      </div>
    </section>
  );
}
