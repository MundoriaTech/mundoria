"use client";

import { Check, Clock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SimpleSelect } from "@/components/ui/select";

/**
 * Work an action item from the action centre (ADM-02.02): acknowledge,
 * snooze for a day, assign an owner, resolve or dismiss with a note.
 */
export function ActionItemControls({
  admins,
  itemId,
  ownerId,
  status,
}: {
  admins: { full_name: string | null; id: string }[];
  itemId: string;
  ownerId: string | null;
  status: string;
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [resolution, setResolution] = useState("");
  const [closing, setClosing] = useState(false);

  async function act(
    action: "acknowledge" | "snooze" | "resolve" | "dismiss" | "assign",
    extra: Record<string, unknown> = {},
    doneTitle: string,
  ) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/action-items/${itemId}`, {
        body: JSON.stringify({ action, ...extra }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(result.error ?? "Couldn't update this item.");
      }
      success({ kind: "updated", title: doneTitle });
      setClosing(false);
      setResolution("");
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Couldn't update this item.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="w-full min-w-0 sm:min-w-[260px]">
      <div className="flex flex-wrap items-center gap-2">
        {status === "open" ? (
          <Button
            disabled={busy}
            onClick={() => void act("acknowledge", {}, "Acknowledged")}
            size="sm"
            type="button"
          >
            <Check className="mr-1 h-3.5 w-3.5" />
            Acknowledge
          </Button>
        ) : null}
        <Button
          disabled={busy}
          onClick={() => void act("snooze", { snoozeHours: 24 }, "Snoozed for 24 hours")}
          size="sm"
          type="button"
          variant="outline"
        >
          <Clock className="mr-1 h-3.5 w-3.5" />
          Snooze 24h
        </Button>
        <div className="w-44">
          <SimpleSelect
            aria-label="Owner"
            disabled={busy}
            emptyLabel="Unassigned"
            onChange={(value) =>
              void act(
                "assign",
                { ownerId: value || null },
                value ? "Owner assigned" : "Owner removed",
              )
            }
            options={admins.map((admin) => ({
              label: admin.full_name ?? "Admin",
              value: admin.id,
            }))}
            placeholder="Assign owner"
            size="sm"
            value={ownerId ?? ""}
          />
        </div>
        <Button
          disabled={busy}
          onClick={() => setClosing((value) => !value)}
          size="sm"
          type="button"
          variant="outline"
        >
          Resolve…
        </Button>
      </div>
      {closing ? (
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <Input
            onChange={(event) => setResolution(event.target.value)}
            placeholder="What happened? (required)"
            value={resolution}
          />
          <Button
            disabled={busy || resolution.trim().length < 3}
            onClick={() =>
              void act("resolve", { resolution: resolution.trim() }, "Resolved")
            }
            size="sm"
            type="button"
          >
            Resolve
          </Button>
          <Button
            disabled={busy || resolution.trim().length < 3}
            onClick={() =>
              void act("dismiss", { resolution: resolution.trim() }, "Dismissed")
            }
            size="sm"
            type="button"
            variant="destructive"
          >
            Dismiss
          </Button>
        </div>
      ) : null}
      {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}
    </div>
  );
}
