"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ActionError } from "@/components/shared/action-error";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { humanize } from "@/lib/admin/format";

type Eligible = {
  cleanerId: string;
  cleanerName: string | null;
  distanceMetres: number | null;
  preferred: boolean;
  reliability: number;
  score: number;
  tier: string;
};

type Ineligible = {
  cleanerId: string;
  cleanerName: string | null;
  distanceMetres: number | null;
  reasonLabels: string[];
  reliability: number;
  tier: string;
};

function miles(metres: number | null) {
  if (metres == null) return "—";
  return `${(metres / 1609.34).toFixed(1)} mi`;
}

/**
 * Replace assigned cleaner — candidate panel (ADM-06.01). Shows engine-ranked
 * eligible cleaners and ineligible ones with reasons; Invite uses reassign.
 */
export function ReplaceCleanerPanel({ bookingId }: { bookingId: string }) {
  const router = useRouter();
  const { success } = useFeedback();
  const [eligible, setEligible] = useState<Eligible[]>([]);
  const [ineligible, setIneligible] = useState<Ineligible[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showIneligible, setShowIneligible] = useState(false);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(
        `/api/admin/bookings/${bookingId}/replacement-candidates`,
      );
      const result = (await response.json().catch(() => ({}))) as {
        eligible?: Eligible[];
        error?: string;
        ineligible?: Ineligible[];
      };
      if (!response.ok) {
        throw new Error(result.error ?? "Couldn't load candidates.");
      }
      setEligible(result.eligible ?? []);
      setIneligible(result.ineligible ?? []);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Couldn't load candidates.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId]);

  async function invite(cleanerId: string, name: string | null) {
    if (note.trim().length < 3) {
      setError("Add a short note for the audit trail before inviting.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/bookings/${bookingId}`, {
        body: JSON.stringify({
          action: "reassign",
          cleanerId,
          note: note.trim(),
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(result.error ?? "Couldn't invite that cleaner.");
      }
      success({
        kind: "sent",
        note: `${name ?? "The cleaner"} has been offered the visit.`,
        title: "Replacement invited",
      });
      setNote("");
      router.refresh();
      await load();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Couldn't invite that cleaner.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Replace cleaner</h2>
        <Button
          disabled={loading || busy}
          onClick={() => void load()}
          size="sm"
          type="button"
          variant="outline"
        >
          Refresh candidates
        </Button>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Ranked by the matching engine. Invite offers the visit to that cleaner
        without changing the booking price.
      </p>
      <Input
        className="mt-3"
        onChange={(event) => setNote(event.target.value)}
        placeholder="Required note — why this cleaner?"
        value={note}
      />

      {loading ? (
        <p className="mt-4 text-sm text-muted-foreground">Loading candidates…</p>
      ) : (
        <>
          <ul className="mt-4 divide-y">
            {eligible.length === 0 ? (
              <li className="py-3 text-sm text-muted-foreground">
                No eligible cleaners right now. Check the ineligible list or run
                Find Replacement.
              </li>
            ) : (
              eligible.map((row) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-2 py-3"
                  key={row.cleanerId}
                >
                  <div>
                    <p className="font-medium">
                      {row.cleanerName ?? "Cleaner"}
                      {row.preferred ? (
                        <span className="ml-2 text-xs font-normal text-[#524096]">
                          preferred
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {humanize(row.tier)} · reliability {row.reliability} ·{" "}
                      {miles(row.distanceMetres)}
                    </p>
                  </div>
                  <Button
                    disabled={busy || note.trim().length < 3}
                    onClick={() => void invite(row.cleanerId, row.cleanerName)}
                    size="sm"
                    type="button"
                  >
                    Invite
                  </Button>
                </li>
              ))
            )}
          </ul>

          {ineligible.length ? (
            <div className="mt-3">
              <button
                className="text-sm font-medium text-[#524096] hover:underline"
                onClick={() => setShowIneligible((value) => !value)}
                type="button"
              >
                {showIneligible ? "Hide" : "Show"} {ineligible.length} ineligible
                cleaner{ineligible.length === 1 ? "" : "s"}
              </button>
              {showIneligible ? (
                <ul className="mt-2 divide-y text-sm">
                  {ineligible.map((row) => (
                    <li className="py-2" key={row.cleanerId}>
                      <p className="font-medium text-muted-foreground">
                        {row.cleanerName ?? "Cleaner"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {row.reasonLabels.join(" · ")}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </>
      )}

      {error ? (
        <div className="mt-3">
          <ActionError message={error} title="Couldn't update candidates" />
        </div>
      ) : null}
    </section>
  );
}
