"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";

export function BookingTestLabel({ bookingId, markedAsTest }: { bookingId: string; markedAsTest: boolean }) {
  const router = useRouter();
  const [isTest, setIsTest] = useState(markedAsTest);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function changeLabel() {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/bookings/${bookingId}/test-label`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markedAsTest: !isTest }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "Couldn’t save the booking label.");
        return;
      }
      setIsTest(data.markedAsTest);
      router.refresh();
    } catch {
      setError("Couldn’t save the booking label.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <Button disabled={saving} onClick={() => void changeLabel()} size="sm" type="button" variant="outline">
        {saving ? "Saving…" : isTest ? "Remove test label" : "Mark as test booking"}
      </Button>
      {error ? <p className="mt-1 text-sm text-destructive" role="alert">{error}</p> : null}
    </div>
  );
}
