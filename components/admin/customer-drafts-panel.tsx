"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  dateOptions,
  LENGTHS,
  selectClass,
  timeOptions,
} from "@/components/admin/booking-edit-panel";
import { AppModal } from "@/components/shared/app-modal";
import { useFeedback } from "@/components/shared/feedback-provider";
import { Button } from "@/components/ui/button";
import { RoundCheckbox } from "@/components/ui/round-checkbox";
import { SimpleSelect } from "@/components/ui/select";

export type DraftValues = {
  addOns: string[];
  addressId: string;
  bathrooms: number;
  bedrooms: number;
  cleaningStandard: "essential" | "enhanced" | "comprehensive";
  durationHours: number;
  frequency: "once" | "weekly" | "fortnightly" | "monthly";
  /** Set (instead of a saved address) when the customer has no account yet. */
  guestAddress: { addressLine1: string; city: string; postcode: string } | null;
  scheduledDate: string;
  scheduledTime: string;
  specialInstructions: string;
};

export type AdminDraftRow = {
  addOnOptions: Array<{ id: string; label: string }>;
  id: string;
  preparedByAdmin: boolean;
  resumeUrl: string;
  serviceLabel: string;
  step: string;
  updatedAt: string;
  /** Null when the draft is too incomplete to edit (no service or address yet). */
  values: DraftValues | null;
};

const ROOM_COUNTS = Array.from({ length: 11 }, (_, i) => ({ label: String(i), value: String(i) }));

function when(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    timeZone: "Europe/London",
  });
}

/**
 * The customer's unfinished bookings (not paid yet), including ones an admin
 * prepared. Admins can change the details and re-send the link.
 */
export function CustomerDraftsPanel({
  addresses,
  customerName,
  drafts,
}: {
  addresses: Array<{ id: string; label: string }>;
  customerName: string;
  drafts: AdminDraftRow[];
}) {
  const [editing, setEditing] = useState<AdminDraftRow | null>(null);
  const { success } = useFeedback();
  if (!drafts.length) return null;

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">Unfinished bookings</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Not paid yet, so not bookings yet. Change the details and re-send the link; {customerName} confirms and
        adds their card.
      </p>
      <ul className="mt-4 divide-y text-sm">
        {drafts.map((draft) => (
          <li className="flex flex-wrap items-center justify-between gap-2 py-3" key={draft.id}>
            <div className="min-w-0">
              <p className="font-medium">
                {draft.serviceLabel}
                {draft.values ? ` · ${draft.values.scheduledDate} ${draft.values.scheduledTime}` : ""}
              </p>
              <p className="text-xs text-muted-foreground">
                {draft.preparedByAdmin ? "Prepared by an admin" : "Started by the customer"} · reached{" "}
                {draft.step.replaceAll("_", " ")} · updated {when(draft.updatedAt)}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                className="text-sm font-medium text-[#6a45b8] hover:underline"
                onClick={() => {
                  void navigator.clipboard.writeText(draft.resumeUrl).then(() =>
                    success({ kind: "updated", note: "Paste it into a text or email.", title: "Link copied" }),
                  );
                }}
                type="button"
              >
                Copy link
              </button>
              {draft.values ? (
                <button
                  className="text-sm font-medium text-[#6a45b8] hover:underline"
                  onClick={() => setEditing(draft)}
                  type="button"
                >
                  Edit
                </button>
              ) : (
                <span className="text-xs text-muted-foreground">Too early to edit</span>
              )}
            </div>
          </li>
        ))}
      </ul>
      {editing?.values ? (
        <DraftEditor
          addresses={addresses}
          customerName={customerName}
          draft={editing}
          initial={editing.values}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </section>
  );
}

export function DraftEditor({
  addresses,
  customerName,
  draft,
  initial,
  onClose,
}: {
  addresses: Array<{ id: string; label: string }>;
  customerName: string;
  draft: AdminDraftRow;
  initial: DraftValues;
  onClose: () => void;
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const [values, setValues] = useState<DraftValues>(initial);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof DraftValues>(key: K, value: DraftValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));
  const setGuest = (patch: Partial<NonNullable<DraftValues["guestAddress"]>>) =>
    setValues((current) => ({
      ...current,
      guestAddress: current.guestAddress ? { ...current.guestAddress, ...patch } : current.guestAddress,
    }));
  const label = "text-xs font-medium text-muted-foreground";
  const inputClass =
    "w-full rounded-md border border-[#e8e8eb] bg-white px-3 py-2 text-sm text-[#1c133b] outline-none focus:border-[#524096]";

  async function save() {
    setBusy(true);
    setError("");
    const response = await fetch(`/api/admin/booking-drafts/${draft.id}`, {
      body: JSON.stringify({ ...values, notify }),
      headers: { "Content-Type": "application/json" },
      method: "PATCH",
    });
    const result = (await response.json().catch(() => ({}))) as { emailSent?: boolean; error?: string };
    setBusy(false);
    if (!response.ok) {
      setError(result.error ?? "Couldn't save the changes.");
      return;
    }
    success({
      kind: "updated",
      note: notify
        ? result.emailSent
          ? `${customerName} has been emailed the updated link.`
          : "Saved, but the email didn't send. Use Copy link instead."
        : "Saved. Nobody was emailed.",
      title: "Unfinished booking updated",
    });
    onClose();
    router.refresh();
  }

  return (
    <AppModal
      className="max-w-2xl"
      description={`${draft.serviceLabel}. Nothing is charged: ${customerName} sees the new details and price at checkout.`}
      dismissOnOverlay={false}
      onClose={onClose}
      title="Edit unfinished booking"
    >
      <div className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className={label}>Date</span>
            <SimpleSelect
              aria-label="Date"
              className={selectClass}
              onChange={(value) => set("scheduledDate", value)}
              options={dateOptions(values.scheduledDate)}
              value={values.scheduledDate}
            />
          </label>
          <label className="space-y-1">
            <span className={label}>Start time</span>
            <SimpleSelect
              aria-label="Start time"
              className={selectClass}
              onChange={(value) => set("scheduledTime", value)}
              options={timeOptions(values.scheduledTime)}
              value={values.scheduledTime}
            />
          </label>
          <label className="space-y-1">
            <span className={label}>Length</span>
            <SimpleSelect
              aria-label="Length"
              className={selectClass}
              onChange={(value) => set("durationHours", Number(value))}
              options={Array.from(new Set([...LENGTHS, values.durationHours]))
                .sort((a, b) => a - b)
                .map((hours) => ({ label: `${hours} hours`, value: String(hours) }))}
              value={String(values.durationHours)}
            />
          </label>
          <label className="space-y-1">
            <span className={label}>How often</span>
            <SimpleSelect
              aria-label="How often"
              className={selectClass}
              onChange={(value) => set("frequency", value as DraftValues["frequency"])}
              options={[
                { label: "One visit", value: "once" },
                { label: "Weekly", value: "weekly" },
                { label: "Fortnightly", value: "fortnightly" },
                { label: "Monthly", value: "monthly" },
              ]}
              value={values.frequency}
            />
          </label>
          <label className="space-y-1">
            <span className={label}>Cleaning standard</span>
            <SimpleSelect
              aria-label="Cleaning standard"
              className={selectClass}
              onChange={(value) => set("cleaningStandard", value as DraftValues["cleaningStandard"])}
              options={[
                { label: "Essential", value: "essential" },
                { label: "Enhanced", value: "enhanced" },
                { label: "Comprehensive", value: "comprehensive" },
              ]}
              value={values.cleaningStandard}
            />
          </label>
          {values.guestAddress ? (
            <>
              <label className="space-y-1 sm:col-span-2">
                <span className={label}>Address (no account yet — what they typed)</span>
                <input
                  aria-label="Address"
                  className={inputClass}
                  onChange={(event) => setGuest({ addressLine1: event.target.value })}
                  value={values.guestAddress.addressLine1}
                />
              </label>
              <label className="space-y-1">
                <span className={label}>Town or city</span>
                <input
                  aria-label="Town or city"
                  className={inputClass}
                  onChange={(event) => setGuest({ city: event.target.value })}
                  value={values.guestAddress.city}
                />
              </label>
              <label className="space-y-1">
                <span className={label}>Postcode</span>
                <input
                  aria-label="Postcode"
                  className={inputClass}
                  onChange={(event) => setGuest({ postcode: event.target.value })}
                  value={values.guestAddress.postcode}
                />
              </label>
            </>
          ) : (
            <label className="space-y-1">
              <span className={label}>Address</span>
              <SimpleSelect
                aria-label="Address"
                className={selectClass}
                onChange={(value) => set("addressId", value)}
                options={addresses.map((address) => ({ label: address.label, value: address.id }))}
                value={values.addressId}
              />
            </label>
          )}
          <label className="space-y-1">
            <span className={label}>Bedrooms</span>
            <SimpleSelect
              aria-label="Bedrooms"
              className={selectClass}
              onChange={(value) => set("bedrooms", Number(value))}
              options={ROOM_COUNTS}
              value={String(values.bedrooms)}
            />
          </label>
          <label className="space-y-1">
            <span className={label}>Bathrooms</span>
            <SimpleSelect
              aria-label="Bathrooms"
              className={selectClass}
              onChange={(value) => set("bathrooms", Number(value))}
              options={ROOM_COUNTS}
              value={String(values.bathrooms)}
            />
          </label>
        </div>
        {draft.addOnOptions.length ? (
          <div>
            <p className={label}>Extras</p>
            <div className="mt-2 grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
              {draft.addOnOptions.map((addOn) => (
                <label className="flex cursor-pointer items-center gap-2.5" key={addOn.id}>
                  <RoundCheckbox
                    checked={values.addOns.includes(addOn.id)}
                    onChange={() =>
                      set(
                        "addOns",
                        values.addOns.includes(addOn.id)
                          ? values.addOns.filter((id) => id !== addOn.id)
                          : [...values.addOns, addOn.id],
                      )
                    }
                  />
                  {addOn.label}
                </label>
              ))}
            </div>
          </div>
        ) : null}
        <textarea
          aria-label="Notes for the cleaner"
          className="min-h-[72px] w-full rounded-md border border-[#e8e8eb] bg-white px-3 py-2 text-sm text-[#1c133b] outline-none focus:border-[#524096]"
          maxLength={2000}
          onChange={(event) => set("specialInstructions", event.target.value)}
          placeholder="Notes for the cleaner"
          value={values.specialInstructions}
        />
        <label className="flex cursor-pointer items-center gap-2.5">
          <RoundCheckbox checked={notify} onChange={(event) => setNotify(event.target.checked)} />
          Email {customerName} the updated link
        </label>
        {error ? <p className="text-red-700">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} variant="ghost">
            Cancel
          </Button>
          <Button disabled={busy} onClick={() => void save()}>
            {busy ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>
    </AppModal>
  );
}
