"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ActionError } from "@/components/shared/action-error";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ukDateTime } from "@/lib/admin/format";

/**
 * Pause matching and widen the search radius for one booking (ADM-06.02).
 */
export function MatchingControls({
  bookingId,
  pausedAt,
  radiusOverrideKm,
}: {
  bookingId: string;
  pausedAt: string | null;
  radiusOverrideKm: number | null;
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const [note, setNote] = useState("");
  const [radiusMiles, setRadiusMiles] = useState(
    radiusOverrideKm != null
      ? String(Math.round((radiusOverrideKm / 1.609344) * 10) / 10)
      : "15",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(
    action: "pause" | "resume" | "set_radius" | "clear_radius",
  ) {
    if (note.trim().length < 3) {
      setError("Add a short note for the audit trail.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        action,
        note: note.trim(),
      };
      if (action === "set_radius") {
        const miles = Number(radiusMiles);
        if (!Number.isFinite(miles) || miles <= 0) {
          throw new Error("Enter a radius in miles.");
        }
        body.radiusMiles = miles;
      }
      const response = await fetch(
        `/api/admin/bookings/${bookingId}/matching`,
        {
          body: JSON.stringify(body),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        },
      );
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) throw new Error(result.error ?? "That didn't go through.");
      success({
        kind: "updated",
        title:
          action === "pause"
            ? "Matching paused"
            : action === "resume"
              ? "Matching resumed"
              : action === "clear_radius"
                ? "Radius override cleared"
                : "Radius override saved",
      });
      setNote("");
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "That didn't go through.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">Matching search</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Pause automatic offers, or widen the radius for this booking only.
        Favourites are boosted; blocked pairs are never offered.
      </p>
      <p className="mt-2 text-xs text-muted-foreground">
        {pausedAt
          ? `Paused since ${ukDateTime(pausedAt)}.`
          : "Search is active."}
        {radiusOverrideKm != null
          ? ` Radius override ${(radiusOverrideKm / 1.609344).toFixed(1)} mi.`
          : " Using each cleaner's own radius (capped at 25 mi)."}
      </p>
      <Input
        className="mt-3"
        onChange={(event) => setNote(event.target.value)}
        placeholder="Required note"
        value={note}
      />
      <div className="mt-3 flex flex-wrap gap-2">
        {pausedAt ? (
          <Button
            disabled={busy || note.trim().length < 3}
            onClick={() => void run("resume")}
            size="sm"
            type="button"
          >
            Resume search
          </Button>
        ) : (
          <Button
            disabled={busy || note.trim().length < 3}
            onClick={() => void run("pause")}
            size="sm"
            type="button"
            variant="outline"
          >
            Pause search
          </Button>
        )}
        <span className="flex items-center gap-2">
          <Input
            className="h-8 w-20 text-sm"
            inputMode="decimal"
            onChange={(event) => setRadiusMiles(event.target.value)}
            value={radiusMiles}
          />
          <span className="text-xs text-muted-foreground">mi</span>
          <Button
            disabled={busy || note.trim().length < 3}
            onClick={() => void run("set_radius")}
            size="sm"
            type="button"
            variant="outline"
          >
            Set radius
          </Button>
          {radiusOverrideKm != null ? (
            <Button
              disabled={busy || note.trim().length < 3}
              onClick={() => void run("clear_radius")}
              size="sm"
              type="button"
              variant="ghost"
            >
              Clear
            </Button>
          ) : null}
        </span>
      </div>
      {error ? (
        <div className="mt-3">
          <ActionError message={error} title="Couldn't update matching" />
        </div>
      ) : null}
    </section>
  );
}
