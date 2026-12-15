"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";

import { BookingSelectionPrompt } from "@/components/customer/booking-selection-prompt";
import { RecurringBookingCalendar } from "@/components/customer/recurring-booking-calendar";
import { ActionError } from "@/components/shared/action-error";
import { DatePickerField } from "@/components/shared/date-picker-field";
import { useFeedback } from "@/components/shared/feedback-provider";
import { SimpleSelect } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RoundCheckbox } from "@/components/ui/round-checkbox";
import { SERVICES, SERVICE_ADD_ONS } from "@/lib/customer/services";
import { dayWindowSlots } from "@/components/shared/time-slot-picker";
import { MIN_BOOKING_HOURS, MAX_BOOKING_HOURS } from "@/lib/bookings/duration";
import { customVisitDateIssue } from "@/lib/bookings/custom-visit-dates";

const ASSISTED_SERVICES = SERVICES.filter((service) =>
  ["residential", "moving_home", "short_term_rental"].includes(service.category),
);

const selectClass =
  "h-11 w-full rounded-md border border-input bg-background px-3 text-sm";

export function AssistedCustomerForm() {
  const router = useRouter();
  const { success } = useFeedback();
  const [person, setPerson] = useState({ email: "", firstName: "", lastName: "", phone: "" });
  const [withBooking, setWithBooking] = useState(true);
  const [booking, setBooking] = useState({
    accessNotes: "",
    bathrooms: "1",
    bedrooms: "1",
    city: "",
    cleaningStandard: "",
    durationHours: "2.5",
    frequency: "once",
    hasPets: "",
    house: "",
    notes: "",
    postcode: "",
    propertyType: "flat",
    scheduledDate: "",
    scheduledTime: "09:00",
    serviceType: "regular",
    street: "",
  });
  const [addOns, setAddOns] = useState<string[]>([]);
  const [alternateTimes, setAlternateTimes] = useState<string[]>([]);
  const [preferredCleanerId, setPreferredCleanerId] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [customRecurrenceDates, setCustomRecurrenceDates] = useState<string[]>([]);
  const [showDatePrompt, setShowDatePrompt] = useState(false);
  const datePromptSeen = useRef(false);
  const [existing, setExisting] = useState<{
    cleaners: Array<{ id: string; lastVisit: string; name: string; visits: number }>;
    fullName: string | null;
  } | null>(null);

  /** An existing customer: show their previous cleaners to book again. */
  async function lookUpEmail(email: string) {
    setExisting(null);
    setPreferredCleanerId("");
    if (!email.includes("@")) return;
    const response = await fetch(`/api/admin/customers/lookup?email=${encodeURIComponent(email)}`).catch(() => null);
    const result = (await response?.json().catch(() => null)) as {
      cleaners?: Array<{ id: string; lastVisit: string; name: string; visits: number }>;
      exists?: boolean;
      fullName?: string | null;
    } | null;
    if (result?.exists) setExisting({ cleaners: result.cleaners ?? [], fullName: result.fullName ?? null });
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ bookingLink: string | null; emailSent: boolean; newAccount: boolean } | null>(null);

  const service = ASSISTED_SERVICES.find((item) => item.value === booking.serviceType);
  const availableAddOns = useMemo(
    () =>
      SERVICE_ADD_ONS.filter(
        (addOn) => !addOn.categories || (service && addOn.categories.includes(service.category)),
      ),
    [service],
  );
  // Bookings can be for later today, so the earliest pickable date is today (UK).
  const todayUk = new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Europe/London",
    year: "numeric",
  }).format(new Date());

  const visitDateSelection = {
    isRecurring: booking.frequency !== "once",
    recurrencePattern: booking.frequency === "once" ? null : booking.frequency,
    scheduledDate: booking.scheduledDate,
    serviceType: booking.serviceType,
    customRecurrenceDates,
  };
  const dateIssue = withBooking ? customVisitDateIssue(visitDateSelection) : null;
  const recurringCalendar = booking.frequency === "custom" && booking.serviceType === "regular";

  function setB<K extends keyof typeof booking>(key: K, value: string) {
    if (["scheduledDate", "frequency", "serviceType"].includes(key) && booking[key] !== value) {
      setCustomRecurrenceDates([]);
    }
    setBooking(current => ({
      ...current,
      [key]: value,
      ...(key === "serviceType" && value !== "regular" && current.frequency === "custom" ? { frequency: "once" } : {}),
    }));
  }

  function chooseFirstDate(date: string) {
    setB("scheduledDate", date);
    if (date && !booking.scheduledDate && booking.serviceType === "regular" &&
      booking.frequency !== "custom" && !datePromptSeen.current) {
      datePromptSeen.current = true;
      setShowDatePrompt(true);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (withBooking && booking.hasPets === "") {
      setError("Say whether there are pets at the property.");
      return;
    }
    if (withBooking && !booking.scheduledDate) {
      setError("Choose the first visit date.");
      return;
    }
    if (dateIssue) {
      setError(dateIssue);
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/admin/customers", {
        body: JSON.stringify({
          ...person,
          booking: withBooking
            ? {
                accessNotes: booking.accessNotes,
                addOns: addOns.filter((id) => availableAddOns.some((addOn) => addOn.id === id)),
                alternateTimes: alternateTimes.filter((time) => time !== booking.scheduledTime),
                bathrooms: Number(booking.bathrooms),
                bedrooms: Number(booking.bedrooms),
                city: booking.city,
                cleaningStandard: booking.cleaningStandard || undefined,
                durationHours: Number(booking.durationHours),
                frequency: booking.frequency,
                hasPets: booking.hasPets === "yes",
                house: booking.house,
                notes: booking.notes,
                postcode: booking.postcode,
                preferredCleanerId: preferredCleanerId || null,
                promoCode,
                propertyType: booking.propertyType,
                customRecurrenceDates,
                scheduledDate: booking.scheduledDate,
                scheduledTime: booking.scheduledTime,
                serviceType: booking.serviceType,
                street: booking.street,
              }
            : null,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const data = (await response.json().catch(() => ({}))) as {
        bookingLink?: string | null;
        emailSent?: boolean;
        error?: string;
        newAccount?: boolean;
      };
      if (!response.ok) {
        setError(data.error ?? "Couldn’t do that. Check the details and try again.");
        return;
      }
      setResult({
        bookingLink: data.bookingLink ?? null,
        emailSent: Boolean(data.emailSent),
        newAccount: Boolean(data.newAccount),
      });
      success({
        kind: "saved",
        note: data.emailSent
          ? "We've emailed them. They add their own card to confirm."
          : "The email didn't send. Share the booking link with them instead.",
        title: data.newAccount ? "Account created" : "Booking sent to confirm",
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <div className="space-y-3 rounded-xl border bg-card p-4 sm:p-5">
        <p className="font-semibold">
          {result.newAccount ? "Account created." : "Booking prepared on their existing account."}
        </p>
        <p className="text-sm text-muted-foreground">
          {result.emailSent
            ? result.newAccount
              ? "They've been emailed a link to set their password. It then opens their booking to check and add a card."
              : "They've been emailed a link to check the booking and add a card."
            : "The email didn't send, so share the link below with them."}{" "}
          The booking is only made once they confirm, and nothing is charged until a cleaner is confirmed.
        </p>
        {result.bookingLink ? (
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              Booking link (works once they&apos;re signed in; you can also text it to them)
            </p>
            <Input onFocus={(event) => event.currentTarget.select()} readOnly value={result.bookingLink} />
          </div>
        ) : null}
        <Button onClick={() => window.location.reload()} type="button" variant="outline">
          Help another customer
        </Button>
      </div>
    );
  }

  return (
    <form className="space-y-6 rounded-xl border bg-card p-4 sm:p-5" onSubmit={submit}>
      <section className="space-y-3">
        <h2 className="font-semibold">Customer</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name">
            <Input onChange={(e) => setPerson({ ...person, firstName: e.target.value })} required value={person.firstName} />
          </Field>
          <Field label="Last name">
            <Input onChange={(e) => setPerson({ ...person, lastName: e.target.value })} value={person.lastName} />
          </Field>
          <Field label="Email">
            <Input
              onBlur={(e) => void lookUpEmail(e.target.value.trim())}
              onChange={(e) => setPerson({ ...person, email: e.target.value })}
              required
              type="email"
              value={person.email}
            />
            {existing ? (
              <span className="text-xs text-emerald-700">
                Existing customer{existing.fullName ? `: ${existing.fullName}` : ""}. The booking goes on their account.
              </span>
            ) : null}
          </Field>
          <Field label="Mobile">
            <Input inputMode="tel" onChange={(e) => setPerson({ ...person, phone: e.target.value })} required value={person.phone} />
          </Field>
        </div>
      </section>

      <label className="flex items-center gap-2 text-sm font-medium">
        <RoundCheckbox
          checked={withBooking}
          onChange={(e) => setWithBooking(e.target.checked)}
        />
        Prepare a booking for them
      </label>

      {withBooking ? (
        <>
          <section className="space-y-3">
            <h2 className="font-semibold">The clean</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Service">
                <SimpleSelect className={selectClass} onChange={(v) => setB("serviceType", v)} options={ASSISTED_SERVICES.map((item) => ({ label: item.label, value: item.value }))} value={booking.serviceType} />
              </Field>
              <Field label="Cleaning standard">
                <SimpleSelect className={selectClass} emptyLabel="Recommended for this service" onChange={(v) => setB("cleaningStandard", v)} options={[{ label: "Essential", value: "essential" }, { label: "Enhanced", value: "enhanced" }, { label: "Comprehensive", value: "comprehensive" }]} value={booking.cleaningStandard} />
              </Field>
              {!recurringCalendar ? (
                <Field label="Date">
                  <DatePickerField
                    min={todayUk}
                    onChange={chooseFirstDate}
                    required
                    value={booking.scheduledDate}
                  />
                </Field>
              ) : null}
              <Field label="Start time">
                <Input onChange={(e) => setB("scheduledTime", e.target.value)} required step={1800} type="time" value={booking.scheduledTime} />
              </Field>
              <Field label="Other start times that work (optional)">
                <SimpleSelect
                  className={selectClass}
                  disabled={alternateTimes.length >= 6}
                  emptyLabel={alternateTimes.length >= 6 ? "Up to 6 other times" : "Add a time"}
                  onChange={(time) => {
                    if (time && !alternateTimes.includes(time)) setAlternateTimes([...alternateTimes, time].sort());
                  }}
                  options={dayWindowSlots
                    .filter((slot) => slot !== booking.scheduledTime && !alternateTimes.includes(slot))
                    .map((slot) => ({ label: slot, value: slot }))}
                  value=""
                />
                {alternateTimes.length ? (
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    {alternateTimes.map((time) => (
                      <button
                        className="rounded-full bg-[#efe6ff] px-2.5 py-0.5 text-xs font-medium text-[#6a45b8]"
                        key={time}
                        onClick={() => setAlternateTimes(alternateTimes.filter((item) => item !== time))}
                        title="Remove"
                        type="button"
                      >
                        {time} ×
                      </button>
                    ))}
                  </span>
                ) : null}
              </Field>
              <Field label="Session length (hours)">
                <Input max={MAX_BOOKING_HOURS} min={MIN_BOOKING_HOURS} onChange={(e) => setB("durationHours", e.target.value)} required step={0.5} type="number" value={booking.durationHours} />
              </Field>
              <Field label="How often">
                <SimpleSelect className={selectClass} onChange={(v) => setB("frequency", v)} options={[{ label: "One visit", value: "once" }, { label: "Weekly", value: "weekly" }, { label: "Fortnightly", value: "fortnightly" }, { label: "Monthly", value: "monthly" },
                  ...(booking.serviceType === "regular" ? [{ label: "Choose custom dates", value: "custom" }] : []),
                ]} value={booking.frequency} />
              </Field>
            </div>
            {recurringCalendar ? (
              <RecurringBookingCalendar
                draft={visitDateSelection}
                minDate={todayUk}
                disabled={busy}
                onFirstDateChange={chooseFirstDate}
                onChange={setCustomRecurrenceDates}
              />
            ) : null}
            {availableAddOns.length ? (
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Extras</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {availableAddOns.map((addOn) => (
                    <label className="flex items-center gap-2 text-sm" key={addOn.id}>
                      <RoundCheckbox
                        checked={addOns.includes(addOn.id)}
                        onChange={(e) =>
                          setAddOns((current) =>
                            e.target.checked
                              ? [...current, addOn.id]
                              : current.filter((id) => id !== addOn.id),
                          )
                        }
                      />
                      {addOn.label}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
          </section>

          <section className="space-y-3">
            <h2 className="font-semibold">Address</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="House or flat number / name">
                <Input onChange={(e) => setB("house", e.target.value)} required value={booking.house} />
              </Field>
              <Field label="Street">
                <Input onChange={(e) => setB("street", e.target.value)} required value={booking.street} />
              </Field>
              <Field label="Town or city">
                <Input onChange={(e) => setB("city", e.target.value)} required value={booking.city} />
              </Field>
              <Field label="Postcode">
                <Input onChange={(e) => setB("postcode", e.target.value)} required value={booking.postcode} />
              </Field>
              <Field label="Property type">
                <SimpleSelect className={selectClass} onChange={(v) => setB("propertyType", v)} options={[{ label: "Flat", value: "flat" }, { label: "House", value: "house" }, { label: "Other", value: "other" }]} value={booking.propertyType} />
              </Field>
              <Field label="Pets at the property?">
                <SimpleSelect className={selectClass} onChange={(v) => setB("hasPets", v)} options={[{ label: "No pets", value: "no" }, { label: "Yes, pets", value: "yes" }]} placeholder="Choose…" value={booking.hasPets} />
              </Field>
              <Field label="Bedrooms">
                <Input max={12} min={0} onChange={(e) => setB("bedrooms", e.target.value)} required type="number" value={booking.bedrooms} />
              </Field>
              <Field label="Bathrooms">
                <Input max={10} min={1} onChange={(e) => setB("bathrooms", e.target.value)} required type="number" value={booking.bathrooms} />
              </Field>
            </div>
            {existing?.cleaners.length ? (
              <Field label="Cleaner">
                <SimpleSelect
                  className={selectClass}
                  emptyLabel="Best available cleaner"
                  onChange={(value) => setPreferredCleanerId(value)}
                  options={existing.cleaners.map((cleaner) => ({
                    label: `${cleaner.name} (${cleaner.visits} visit${cleaner.visits === 1 ? "" : "s"}, last ${new Date(
                      `${cleaner.lastVisit}T12:00:00`,
                    ).toLocaleDateString("en-GB", { day: "numeric", month: "short" })})`,
                    value: cleaner.id,
                  }))}
                  value={preferredCleanerId}
                />
              </Field>
            ) : null}
            <Field label="Promo code (optional)">
              <Input
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder="Checked when the customer confirms"
                value={promoCode}
              />
            </Field>
            <Field label="Access notes (optional)">
              <Input
                onChange={(e) => setB("accessNotes", e.target.value)}
                placeholder="Parking, door code, key safe…"
                value={booking.accessNotes}
              />
            </Field>
            <Field label="Notes for the cleaner (optional)">
              <textarea
                className="min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                onChange={(e) => setB("notes", e.target.value)}
                value={booking.notes}
              />
            </Field>
          </section>
          <p className="text-xs text-muted-foreground">
            The customer sees the full price when they confirm. Office and recovery
            cleans need extra questions, so send those customers the normal booking
            link instead.
          </p>
        </>
      ) : null}

      {showDatePrompt && withBooking ? (
        <BookingSelectionPrompt
          title="Want to choose dates for more visits?"
          description="Pick each future clean on the calendar. Only the dates you select are included."
          secondaryLabel="No, keep going"
          primaryLabel="Yes, choose dates"
          onDismiss={() => setShowDatePrompt(false)}
          onPrimary={() => { setB("frequency", "custom"); setShowDatePrompt(false); }}
        />
      ) : null}
      {error ? <ActionError message={error} title="Couldn’t do that" /> : null}
      <Button disabled={busy || Boolean(dateIssue)} type="submit">
        {busy
          ? "Working…"
          : withBooking
            ? "Create account and send booking"
            : "Create account"}
      </Button>
    </form>
  );
}

function Field({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <label className="block space-y-1.5 text-sm font-medium">
      <span>{label}</span>
      {children}
    </label>
  );
}
