"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { NationalInsuranceStep } from "@/components/cleaner/onboarding-compliance-steps";
import { Button } from "@/components/ui/button";
import { isValidNiNumber } from "@/lib/cleaner/onboarding-compliance";

export function ApplicationNationalInsuranceForm() {
  const router = useRouter();
  const [number, setNumber] = useState("");
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!isValidNiNumber(number)) {
      setError("Enter a valid National Insurance number.");
      return;
    }

    setSaving(true);
    setError(undefined);
    try {
      const response = await fetch("/api/cleaner/national-insurance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nationalInsuranceNumber: number }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        setError(result.error ?? "We couldn’t save your National Insurance number. Try again.");
        return;
      }
      setNumber("");
      setSaved(true);
      router.refresh();
    } catch {
      setError("We couldn’t save your National Insurance number. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return saved ? (
    <p className="mt-4 text-sm font-medium text-emerald-700" role="status">
      National Insurance number saved.
    </p>
  ) : (
    <form className="mt-4 border-t border-[#f0ecf7] pt-4" onSubmit={save}>
      <fieldset className="space-y-4" disabled={saving}>
        <NationalInsuranceStep
          error={error}
          nationalInsuranceNumber={number}
          onChange={(value) => {
            setNumber(value);
            setError(undefined);
          }}
        />
        <Button className="rounded-full" type="submit">
          {saving ? "Saving…" : "Save National Insurance number"}
        </Button>
      </fieldset>
    </form>
  );
}
