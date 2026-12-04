"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { ActionError } from "@/components/shared/action-error";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { StatusOption } from "@/lib/bookings/transitions";
import { RoundCheckbox } from "@/components/ui/round-checkbox";
import { SimpleSelect } from "@/components/ui/select";

type BookingAction =
  | "reassign"
  | "status"
  | "rematch"
  | "assignTeam"
  | "approve_checkin"
  | "approve_checkout";

type CancelPreview = {
  cleanerAccepted: boolean;
  cleanerCompensationPence: number;
  feePence: number;
  freeCancelHours: number;
  platformSharePence: number;
  refundPence: number;
  waiveAvailable: boolean;
};

function money(pence: number) {
  return `£${(pence / 100).toFixed(2)}`;
}

export function BookingActions({
  allocatedCleaners = 1,
  bookingId,
  canOverrideStatus = false,
  canWaiveFee = false,
  checkinOverrideRequested = false,
  checkoutOverrideRequested = false,
  cleaners,
  currentStatus,
  statusOptions,
  teamMemberIds = [],
}: {
  allocatedCleaners?: number;
  bookingId: string;
  /** Management admins may bypass transition evidence guards (audited). */
  canOverrideStatus?: boolean;
  /** Finance may waive the late-cancellation fee (ADM-13.02). */
  canWaiveFee?: boolean;
  checkinOverrideRequested?: boolean;
  checkoutOverrideRequested?: boolean;
  cleaners: { id: string; full_name: string }[];
  currentStatus: string;
  /** Legal next states from the guarded transition service (ADM-04.02). */
  statusOptions?: StatusOption[];
  teamMemberIds?: string[];
}) {
  const router = useRouter();
  const { confirm, success } = useFeedback();
  const [cleanerId, setCleanerId] = useState("");
  const [teamIds, setTeamIds] = useState<string[]>(teamMemberIds);
  // Only legal next states are offered; guarded ones need a management
  // override, so other roles don't see them at all.
  const visibleStatusOptions = (statusOptions ?? []).filter(
    (option) => canOverrideStatus || option.failures.length === 0,
  );
  const [status, setStatus] = useState<string>(
    () => visibleStatusOptions[0]?.status ?? "",
  );
  const selectedStatusOption = visibleStatusOptions.find(
    (option) => option.status === status,
  );
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [waiveFee, setWaiveFee] = useState(false);
  const [cancelPreview, setCancelPreview] = useState<CancelPreview | null>(null);
  const [statusPreview, setStatusPreview] = useState<string[]>([]);
  const [reassignPreview, setReassignPreview] = useState<string[]>([]);
  const needsTeam = allocatedCleaners > 1;

  async function loadCancelPreview(nextWaive: boolean) {
    const response = await fetch(`/api/admin/bookings/${bookingId}`, {
      body: JSON.stringify({
        action: "status",
        note: note.trim() || "Cancel preview",
        preview: true,
        status: "cancelled",
        waiveFee: nextWaive,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json().catch(() => ({}))) as CancelPreview & {
      error?: string;
    };
    if (!response.ok) {
      setCancelPreview(null);
      setMessage(result.error ?? "Couldn't load the cancellation preview.");
      return;
    }
    setMessage("");
    setCancelPreview(result);
  }

  async function loadStatusPreview(nextStatus: string) {
    const response = await fetch(`/api/admin/bookings/${bookingId}`, {
      body: JSON.stringify({
        action: "status",
        note: note.trim() || "Status preview",
        preview: true,
        status: nextStatus,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json().catch(() => ({}))) as {
      error?: string;
      sideEffects?: string[];
    };
    if (!response.ok) {
      setStatusPreview([]);
      setMessage(result.error ?? "Couldn't load the status preview.");
      return;
    }
    setMessage("");
    setStatusPreview(result.sideEffects ?? []);
  }

  async function loadReassignPreview(nextCleanerId: string) {
    if (!nextCleanerId) {
      setReassignPreview([]);
      return;
    }
    const response = await fetch(`/api/admin/bookings/${bookingId}`, {
      body: JSON.stringify({
        action: "reassign",
        cleanerId: nextCleanerId,
        note: note.trim() || "Reassign preview",
        preview: true,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json().catch(() => ({}))) as {
      error?: string;
      sideEffects?: string[];
    };
    if (!response.ok) {
      setReassignPreview([]);
      setMessage(result.error ?? "Couldn't preview this assignment.");
      return;
    }
    setMessage("");
    setReassignPreview(result.sideEffects ?? []);
  }

  async function onStatusChange(next: string) {
    setStatus(next);
    setWaiveFee(false);
    setCancelPreview(null);
    setStatusPreview([]);
    if (next === "cancelled") {
      await loadCancelPreview(false);
      return;
    }
    if (next) await loadStatusPreview(next);
  }

  async function act(action: BookingAction) {
    if (action === "rematch") {
      const ok = await confirm({
        action: "Find replacement",
        description:
          "This will kick off a rematch for the booking. Make sure the audit note explains why.",
        title: "Find a replacement cleaner?",
        variant: "destructive",
      });
      if (!ok) return;
    }
    if (action === "status" && status === "cancelled") {
      const feeLabel = cancelPreview
        ? waiveFee
          ? "Fee waived."
          : `Fee ${money(cancelPreview.feePence)}.`
        : "";
      const ok = await confirm({
        action: "Cancel booking",
        description: [
          feeLabel,
          cancelPreview && cancelPreview.cleanerCompensationPence > 0
            ? `Cleaner compensation ${money(cancelPreview.cleanerCompensationPence)}.`
            : null,
          "This cannot be undone from here — use Reinstate if you need the visit back.",
        ]
          .filter(Boolean)
          .join(" "),
        title: "Cancel this booking?",
        variant: "destructive",
      });
      if (!ok) return;
    }

    const response = await fetch(`/api/admin/bookings/${bookingId}`, {
      body: JSON.stringify({
        action,
        cleanerId: cleanerId || null,
        cleanerIds: action === "assignTeam" ? teamIds : undefined,
        note,
        override:
          action === "status" &&
          canOverrideStatus &&
          (selectedStatusOption?.failures.length ?? 0) > 0,
        status,
        waiveFee: action === "status" && status === "cancelled" ? waiveFee : undefined,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json()) as {
      error?: string;
      status?: string;
    };

    if (!response.ok) {
      setMessage(result.error ?? "Check the details and try again.");
      return;
    }

    if (response.status === 202 || result.status === "pending_approval") {
      setMessage("");
      success({
        kind: "done",
        note: "A second admin needs to approve this before it happens. You'll be emailed the outcome.",
        title: "Sent for approval",
      });
      router.refresh();
      return;
    }

    setMessage("");
    success({
      kind: "updated",
      title:
        action === "reassign"
          ? "Cleaner reassigned"
          : action === "rematch"
            ? "Rematch started"
            : action === "assignTeam"
              ? "Team assigned"
              : action === "approve_checkin"
                ? "Arrival accepted"
                : action === "approve_checkout"
                  ? "Finish accepted"
                  : "Booking updated",
      note: "The change is in the audit trail.",
    });
    router.refresh();
  }

  async function checkInForCleaner() {
    const ok = await confirm({
      action: "Check in",
      description:
        "Only do this once you've confirmed the cleaner is at the address (for example by phone). It records their arrival without a location so they can start the clean.",
      title: "Check the cleaner in?",
    });
    if (!ok) return;
    await act("approve_checkin");
  }

  async function markNoShow() {
    const ok = await confirm({
      action: "Mark as no-show",
      description:
        "The cleaner is taken off this visit, it counts against their record, the customer is told, and we start finding a replacement.",
      title: "The cleaner isn't coming?",
      variant: "destructive",
    });
    if (!ok) return;
    const response = await fetch(`/api/bookings/${bookingId}/no-show`, {
      body: JSON.stringify({ note }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      setMessage(result.error ?? "Couldn't mark this as a no-show.");
      return;
    }
    setMessage("");
    success({ kind: "updated", title: "Marked as no-show", note: "Finding a replacement now." });
    router.refresh();
  }

  function toggleTeamMember(id: string) {
    setTeamIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id].slice(0, allocatedCleaners),
    );
  }

  return (
    <section className="rounded-xl border bg-card p-5">
      <h2 className="font-semibold">Operations controls</h2>
      <Input
        className="mt-4"
        onChange={(event) => setNote(event.target.value)}
        placeholder="Required audit note"
      />
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <SimpleSelect
          aria-label="Cleaner"
          className="h-11 min-w-0 w-full flex-1 rounded-md border-[#e8e8eb] text-[#1c133b]"
          onChange={(value) => {
            setCleanerId(value);
            void loadReassignPreview(value);
          }}
          options={cleaners.map((cleaner) => ({ label: cleaner.full_name, value: cleaner.id }))}
          placeholder="Select cleaner"
          value={cleanerId}
        />
        <Button
          className="min-h-11 w-full sm:w-auto"
          disabled={!cleanerId || note.length < 3}
          onClick={() => void act("reassign")}
          variant="outline"
        >
          {currentStatus === "pending_match" || !currentStatus
            ? "Assign cleaner"
            : "Reassign"}
        </Button>
      </div>
      {reassignPreview.length ? (
        <div className="mt-2 space-y-1 rounded-lg border border-dashed p-3 text-sm">
          {reassignPreview.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      ) : null}

      {needsTeam ? (
        <div className="mt-4 rounded-lg border border-dashed border-border p-3">
          <p className="text-sm font-semibold">
            Multi-cleaner team ({teamIds.length}/{allocatedCleaners})
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Primary stays on Reassign above. Add the remaining team here.
          </p>
          <div className="mt-3 max-h-40 space-y-2 overflow-y-auto">
            {cleaners.map((cleaner) => (
              <label
                className="flex items-center gap-2 text-sm"
                key={cleaner.id}
              >
                <RoundCheckbox
                  checked={teamIds.includes(cleaner.id)}
                  onChange={() => toggleTeamMember(cleaner.id)}
                />
                {cleaner.full_name}
              </label>
            ))}
          </div>
          <Button
            className="mt-3 min-h-11 w-full"
            disabled={
              note.length < 3 ||
              teamIds.length === 0 ||
              teamIds.length > allocatedCleaners
            }
            onClick={() => void act("assignTeam")}
            variant="outline"
          >
            Save team
          </Button>
        </div>
      ) : null}

      {visibleStatusOptions.length ? (
        <>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <SimpleSelect
              aria-label="Status"
              className="h-11 min-w-0 w-full flex-1 rounded-md border-[#e8e8eb] text-[#1c133b]"
              onChange={(value) => void onStatusChange(value)}
              options={visibleStatusOptions.map((option) => ({
                label:
                  option.failures.length > 0
                    ? `${option.label} (override)`
                    : option.label,
                value: option.status,
              }))}
              value={status}
            />
            <Button
              className="min-h-11 w-full sm:w-auto"
              disabled={note.length < 3 || !status}
              onClick={() => void act("status")}
              variant="outline"
            >
              {status === "cancelled" ? "Cancel booking" : "Update status"}
            </Button>
          </div>
          {status === "cancelled" && cancelPreview ? (
            <div className="mt-2 space-y-2 rounded-lg border border-dashed p-3 text-sm">
              <p>
                Fee {money(cancelPreview.feePence)}
                {cancelPreview.feePence === 0
                  ? ` (free — ${cancelPreview.freeCancelHours}h+ window)`
                  : ""}
                {" · "}
                refund {money(cancelPreview.refundPence)}
                {cancelPreview.cleanerAccepted
                  ? ` · cleaner compensation ${money(cancelPreview.cleanerCompensationPence)}`
                  : " · no cleaner compensation (not accepted)"}
              </p>
              {canWaiveFee && cancelPreview.waiveAvailable ? (
                <label className="flex items-center gap-2">
                  <RoundCheckbox
                    checked={waiveFee}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setWaiveFee(checked);
                      void loadCancelPreview(checked);
                    }}
                  />
                  Waive late-cancellation fee
                </label>
              ) : null}
            </div>
          ) : null}
          {status && status !== "cancelled" && statusPreview.length ? (
            <div className="mt-2 space-y-1 rounded-lg border border-dashed p-3 text-sm">
              {statusPreview.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          ) : null}
          {selectedStatusOption && selectedStatusOption.failures.length > 0 ? (
            <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              Saving this will override a status check and be recorded in
              the audit trail: {selectedStatusOption.failures.join(" ")}
            </p>
          ) : null}
        </>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          No further status changes are available from this state.
        </p>
      )}
      {checkinOverrideRequested || checkoutOverrideRequested ? (
        <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p>
            The cleaner&apos;s {checkinOverrideRequested ? "arrival" : "finish"}{" "}
            failed the location check. Call them if unsure, then accept it so
            the visit can carry on{checkoutOverrideRequested ? " and the customer is charged" : ""}.
          </p>
          <Button
            className="mt-2 min-h-11 w-full"
            disabled={note.length < 3}
            onClick={() =>
              void act(checkinOverrideRequested ? "approve_checkin" : "approve_checkout")
            }
          >
            {checkinOverrideRequested ? "Accept arrival" : "Accept finish"}
          </Button>
        </div>
      ) : null}
      {(currentStatus === "confirmed" || currentStatus === "cleaner_en_route") &&
      !checkinOverrideRequested ? (
        <Button
          className="mt-3 min-h-11 w-full"
          disabled={note.length < 3}
          onClick={() => void checkInForCleaner()}
          variant="outline"
        >
          Check in for the cleaner
        </Button>
      ) : null}
      {currentStatus === "confirmed" || currentStatus === "cleaner_en_route" ? (
        <Button
          className="mt-3 min-h-11 w-full"
          disabled={note.length < 3}
          onClick={() => void markNoShow()}
          variant="destructive"
        >
          Mark as no-show
        </Button>
      ) : null}
      <Button
        className="mt-3 min-h-11 w-full"
        disabled={note.length < 3}
        onClick={() => void act("rematch")}
        variant="destructive"
      >
        Find Replacement
      </Button>
      {message ? (
        <div className="mt-3">
          <ActionError message={message} title="Couldn’t update this booking" />
        </div>
      ) : null}
    </section>
  );
}
