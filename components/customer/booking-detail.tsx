"use client";

import { BookingDocuments } from "@/components/customer/booking-documents";
import {
  Bell,
  Check,
  MessageCircle,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { CleanerMap } from "@/components/customer/cleaner-map";
import { CompletionChecklistConfirmation } from "@/components/customer/completion-checklist-confirmation";
import { FollowOnPayModal } from "@/components/customer/follow-on-pay-modal";
import { BookingOverview } from "@/components/customer/booking/booking-overview";
import {
  EditBookingDialog,
  type EditFocus,
} from "@/components/customer/booking/edit-booking-dialog";
import { ManageBooking } from "@/components/customer/booking/manage-booking";
import {
  pillOutline,
  pillPrimary,
  pillPrimaryStyle,
  SectionBanner,
} from "@/components/customer/dashboard/section-banner";
import { NeedAHand } from "@/components/customer/booking/need-a-hand";
import { VisitStatusCard } from "@/components/customer/booking/visit-status-card";
import { TipPanel } from "@/components/customer/tip-panel";
import { moodMeta, RatingForm } from "@/components/customer/rating-form";
import { RescheduleModal } from "@/components/customer/reschedule-modal";
import type { RatingMood } from "@/types/cleaner";
import { BookingStatusBadge } from "@/components/shared/booking-status-badge";
import { ActionError } from "@/components/shared/action-error";
import { ConfirmModal } from "@/components/shared/confirm-modal";
import { DatePickerField } from "@/components/shared/date-picker-field";
import { useFeedback } from "@/components/shared/feedback-provider";
import { GuidedDisputeForm } from "@/components/shared/guided-dispute-form";
import { SafetyAlertSheet } from "@/components/shared/safety-alert-sheet";
import { Button } from "@/components/ui/button";
import { formatBookingDate } from "@/lib/customer/booking-flow";
import {
  formatConfirmByDeadline,
  isCleanerVisibleToCustomer,
  isWaitingForCleanerAcceptance,
} from "@/lib/customer/booking-visibility";
import {
  bookingServiceName,
  formatMoney,
} from "@/lib/customer/services";
import {
  PAYMENT_HELP_HREF,
  paymentStatusDescription,
  paymentStatusLabel,
} from "@/lib/customer/payment-status";
import { FAQ_LINKS } from "@/lib/seo/faq-links";
import { safetyAlertAllowed } from "@/lib/bookings/safety-alert-shared";
import {
  canCustomerChangeSchedule,
  canCustomerReschedule,
  scheduleChangeFeePreview,
} from "@/lib/bookings/schedule";
import { RESCHEDULE_CUTOFF_HOURS } from "@/lib/bookings/lead-time";
import { receiptAvailable } from "@/lib/customer/receipt";
import { createBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type { Booking, BookingChecklistItem } from "@/types/customer";

const ACCESS_EDITABLE = ["pending_match", "matched", "awaiting_payment", "confirmed", "cleaner_en_route", "in_progress"];

export function BookingDetail({
  checklistItems,
  customerId,
  hasCompletionConfirmation,
  existingRating = null,
  freeCancelHours = 24,
  holdOpenHours,
  initialBooking,
  offerExpiresAt = null,
}: {
  checklistItems: BookingChecklistItem[];
  customerId: string;
  hasCompletionConfirmation: boolean;
  existingRating?: { comment: string | null; mood: RatingMood } | null;
  /** Admin "Free-cancel deadline"; cancel and reschedule rules use it. */
  freeCancelHours?: number;
  /** Admin "Auth window opens" hours, for payment status wording. */
  holdOpenHours?: number;
  initialBooking: Booking;
  offerExpiresAt?: string | null;
}) {
  const router = useRouter();
  const { success } = useFeedback();
  const [booking, setBooking] = useState(initialBooking);
  const [rating, setRating] = useState(existingRating);
  useEffect(() => {
    setRating(existingRating);
  }, [existingRating]);
  const [showCancel, setShowCancel] = useState(false);
  const [showDispute, setShowDispute] = useState(false);
  const [showPay, setShowPay] = useState(false);
  const [showReschedule, setShowReschedule] = useState(false);
  const [showRating, setShowRating] = useState(
    booking.status === "completed" && !existingRating,
  );
  const ratedMood = rating ? moodMeta(rating.mood) : null;
  const [reason, setReason] = useState("");
  // A regular clean asks which one: skip this clean, or end the plan. No
  // default, so nobody ends up cancelling one visit at a time by accident.
  const [cancelScope, setCancelScope] = useState<"visit" | "series" | null>(
    booking.is_recurring ? null : "visit",
  );
  const [pauseStart, setPauseStart] = useState("");
  const [pauseEnd, setPauseEnd] = useState("");
  const [showPause, setShowPause] = useState(false);
  const [editing, setEditing] = useState<EditFocus | null>(null);
  const [showSafety, setShowSafety] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canCancel = useMemo(
    () =>
      canCustomerChangeSchedule({
        actualStartTime: booking.actual_start_time,
        checkinVerified: booking.checkin_verified,
        scheduledDate: booking.scheduled_date,
        scheduledStartTime: booking.scheduled_start_time,
        status: booking.status,
      }),
    [booking],
  );
  const canReschedule = useMemo(
    () =>
      canCustomerReschedule({
        actualStartTime: booking.actual_start_time,
        checkinVerified: booking.checkin_verified,
        scheduledDate: booking.scheduled_date,
        scheduledStartTime: booking.scheduled_start_time,
        status: booking.status,
      }),
    [booking],
  );
  const feePreview = useMemo(
    () =>
      scheduleChangeFeePreview({
        amountTotal: Number(booking.amount_total ?? 0),
        freeCancelHours,
        scheduledDate: booking.scheduled_date,
        scheduledStartTime: booking.scheduled_start_time,
      }),
    [booking, freeCancelHours],
  );
  const hasPaymentMethod = Boolean(booking.stripe_payment_method_id);
  const needsPayment =
    booking.payment_status === "unpaid" &&
    !hasPaymentMethod &&
    booking.status !== "cancelled";
  // Only before the cleaner accepts; after that, changes go through support.
  const canChangePro =
    canCancel &&
    Boolean(booking.cleaner_id) &&
    ["pending_match", "matched"].includes(booking.status) &&
    (!booking.is_recurring || Boolean(booking.parent_booking_id));
  const tipOpen = useMemo(() => {
    if (Number(booking.tip_pence ?? 0) > 0) return false;
    if (!["completed", "awaiting_customer_confirmation"].includes(booking.status)) {
      return false;
    }
    const finished = new Date(
      booking.actual_end_time ?? booking.updated_at,
    ).getTime();
    return Date.now() - finished < 24 * 60 * 60 * 1000;
  }, [booking]);
  const tipStartsCollapsed = Boolean(
    (booking as { tip_declined_at?: string | null }).tip_declined_at,
  );

  const waitingForCleaner = isWaitingForCleanerAcceptance(booking.status);
  // When the card hold is due, in UK time; null once it's due now.
  const holdAtLabel = useMemo(() => {
    const raw =
      (booking as { payment_auth_next_attempt_at?: string | null }).payment_auth_next_attempt_at ??
      (booking as { payment_auth_window_opens_at?: string | null }).payment_auth_window_opens_at;
    if (!raw) return null;
    const at = new Date(raw);
    if (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()) return null;
    const day = at.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      timeZone: "Europe/London",
      weekday: "long",
    });
    const time = at.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/London",
    });
    return `${day} at ${time}`;
  }, [booking]);
  const cleanerVisible = isCleanerVisibleToCustomer(booking.status);

  useEffect(() => {
    setBooking(initialBooking);
  }, [initialBooking]);

  useEffect(() => {
    if (cleanerVisible && booking.cleaner_id && !booking.cleaner) {
      router.refresh();
    }
  }, [booking.cleaner, booking.cleaner_id, cleanerVisible, router]);

  useEffect(() => {
    const supabase = createBrowserClient();
    const channel = supabase
      .channel(`booking-${booking.id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          filter: `id=eq.${booking.id}`,
          schema: "public",
          table: "bookings",
        },
        (payload) => {
          const next = payload.new as Booking;
          setBooking((current) => ({
            ...current,
            ...next,
            cleaner: isCleanerVisibleToCustomer(next.status)
              ? current.cleaner
              : null,
          }));
          if (
            isCleanerVisibleToCustomer(next.status) &&
            !isCleanerVisibleToCustomer(booking.status)
          ) {
            router.refresh();
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          filter: `booking_id=eq.${booking.id}`,
          schema: "public",
          table: "cleaner_locations",
        },
        (payload) => {
          const location = payload.new as {
            latitude?: number;
            longitude?: number;
          };
          const latitude = location.latitude;
          const longitude = location.longitude;
          if (latitude !== undefined && longitude !== undefined) {
            setBooking((current) => ({
              ...current,
              cleaner_live_latitude: latitude,
              cleaner_live_longitude: longitude,
            }));
          }
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [booking.id, booking.status, router]);

  async function cancelBooking() {
    setError(null);
    const response = await fetch(`/api/bookings/${booking.id}/cancel`, {
      body: JSON.stringify({ reason, scope: cancelScope }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(result.error ?? "Unable to cancel booking.");
      return;
    }

    setBooking((current) => ({ ...current, status: "cancelled" }));
    setShowCancel(false);
    success({
      kind: "done",
      title:
        cancelScope === "series"
          ? "Regular clean ended"
          : booking.is_recurring
            ? "Clean skipped"
            : "Booking cancelled",
      note:
        cancelScope === "series"
          ? "Every upcoming clean is cancelled and no new ones will be booked. Any eligible refund goes back to your original payment method."
          : booking.is_recurring
            ? "Your regular clean carries on with the next visit. Any eligible refund goes back to your original payment method."
            : "Any eligible refund will be returned to your original payment method.",
    });
    router.refresh();
  }

  async function changePro() {
    setError(null);
    const response = await fetch(`/api/bookings/${booking.id}/change-pro`, {
      method: "POST",
    });
    const result = (await response.json()) as { error?: string; requested?: boolean };
    if (!response.ok) {
      setError(result.error ?? "Unable to change pro.");
      return;
    }
    if (result.requested) {
      success({
        kind: "sent",
        title: "Request sent to our team",
        note: "Your cleaner has already accepted, so our team will arrange the change and let you know.",
      });
      router.refresh();
      return;
    }
    success({
      kind: "sent",
      title: "Looking for another pro",
      note: booking.is_recurring
        ? "The remaining visits are cancelled and we are searching again."
        : "We have started a new search.",
    });
    router.refresh();
  }

  async function pauseSeries() {
    setError(null);
    const response = await fetch(`/api/bookings/${booking.id}/pause`, {
      body: JSON.stringify({ endsOn: pauseEnd, startsOn: pauseStart }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(result.error ?? "Unable to pause this regular clean.");
      return;
    }
    setShowPause(false);
    success({
      kind: "done",
      title: "Regular clean paused",
      note: "Visits in those dates are skipped. They resume on their own after the pause.",
    });
    router.refresh();
  }

  async function confirmStart() {
    setError(null);
    const response = await fetch(`/api/bookings/${booking.id}/start`, {
      body: JSON.stringify({ role: "customer" }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    const result = (await response.json()) as {
      error?: string;
      penaltyPence?: number;
      started?: boolean;
    };
    if (!response.ok) {
      setError(result.error ?? "Unable to confirm the start.");
      return;
    }
    success({
      kind: "done",
      title: result.started ? "Cleaning has started" : "Waiting for your cleaner",
      note: result.started
        ? result.penaltyPence
          ? `A waiting charge of £${(result.penaltyPence / 100).toFixed(2)} applies after the 5-minute grace.`
          : "You both confirmed, so the clean has started."
        : "Thanks. Your cleaner will start as soon as they're ready.",
    });
    router.refresh();
  }

  const confirmByLabel = offerExpiresAt
    ? formatConfirmByDeadline(offerExpiresAt)
    : null;
  const destination =
    booking.address?.latitude !== null &&
    booking.address?.latitude !== undefined &&
    booking.address.longitude !== null &&
    booking.address.longitude !== undefined
      ? {
          lat: Number(booking.address.latitude),
          lng: Number(booking.address.longitude),
        }
      : null;
  const whenLabel = [
    formatBookingDate(booking.scheduled_date, {
      weekday: "short",
      day: "numeric",
      month: "short",
    }),
    booking.scheduled_start_time.slice(0, 5),
  ]
    .filter(Boolean)
    .join(" · ");
  const placeLabel =
    booking.address?.city ?? booking.address?.postcode ?? null;
  const showSos = safetyAlertAllowed(
    booking.status,
    booking.scheduled_date,
  );

  // Manage booking: self-serve where it is safe, the support team where a
  // change affects price, the cleaner or matching.
  const startAt = new Date(`${booking.scheduled_date}T${String(booking.scheduled_start_time).slice(0, 5)}:00`);
  const shortWhen = (hoursBefore: number) =>
    new Date(startAt.getTime() - hoursBefore * 60 * 60 * 1000).toLocaleString("en-GB", {
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      month: "short",
      timeZone: "Europe/London",
      weekday: "short",
    });
  const visitOpen = !["completed", "cancelled", "awaiting_customer_confirmation"].includes(booking.status);
  const cardChangeable =
    booking.payment_status === "unpaid" &&
    ["pending_match", "matched", "awaiting_payment", "confirmed"].includes(booking.status);
  const manageRows = [
    {
      hint: canReschedule
        ? `Free until ${shortWhen(RESCHEDULE_CUTOFF_HOURS)}`
        : `Date changes close ${RESCHEDULE_CUTOFF_HOURS} hours before the visit`,
      key: "reschedule",
      label: "Change date or time",
      onClick: canReschedule ? () => setShowReschedule(true) : undefined,
    },
    ...(visitOpen
      ? [
          // Self-serve until the reschedule cut-off; after that, the support team.
          ...(canReschedule
            ? [
                { hint: "Rooms, standard, extras or notes. See any price change first.", key: "requirements", label: "Edit cleaning requirements", onClick: () => setEditing("requirements") },
                { hint: "Longer or shorter visit. See any price change first.", key: "duration", label: "Change cleaning duration", onClick: () => setEditing("duration") },
                { hint: "One of your saved addresses. Your cleaner confirms it.", key: "address", label: "Update cleaning address", onClick: () => setEditing("address") },
              ]
            : [
                { hint: `Changes close ${RESCHEDULE_CUTOFF_HOURS} hours before the visit. Message us and we'll help.`, key: "requirements", label: "Edit cleaning requirements", viaSupport: true },
              ]),
        ]
      : []),
    { hint: "Key safe, concierge, parking: only your cleaner sees it", key: "access", label: "Add access instructions" },
    {
      hint: cardChangeable
        ? "Use a different card for this visit"
        : booking.payment_status === "held"
          ? "Your card is already held for this visit"
          : "Not needed for this visit",
      key: "payment",
      label: "Manage payment method",
      onClick: cardChangeable ? () => setShowPay(true) : undefined,
    },
    ...(canChangePro ? [{ hint: "Before your cleaner accepts", key: "pro", label: "Change cleaner", onClick: () => void changePro() }] : []),
    ...(booking.is_recurring && canCancel ? [{ hint: "Skip visits while you are away", key: "pause", label: "Pause for a holiday", onClick: () => setShowPause(true) }] : []),
    ...(showSos ? [{ danger: true, hint: "Urgent help during your visit", key: "sos", label: "Safety alert", onClick: () => setShowSafety(true) }] : []),
    { hint: "Something not right with this visit", key: "report", label: "Report an issue", onClick: () => setShowDispute(true) },
    ...(canCancel
      ? [{ danger: true, hint: `Free until ${shortWhen(freeCancelHours ?? 24)}`, key: "cancel", label: "Cancel booking", onClick: () => setShowCancel(true) }]
      : []),
  ];
  const onSafetyHold = Boolean(booking.safety_hold_at);
  const canMessage = cleanerVisible && Boolean(booking.cleaner_id);
  const needsStartConfirm =
    Boolean(booking.arrived_at) &&
    !booking.customer_start_confirmed_at &&
    ["confirmed", "cleaner_en_route"].includes(booking.status);

  return (
    <div className="min-w-0 space-y-4 sm:space-y-5">
      <header className="flex flex-col gap-4 rounded-[22px] bg-white p-4 sm:p-5">
        <SectionBanner title={bookingServiceName(booking)}>
          {!waitingForCleaner && booking.status !== "cancelled" ? (
            <BookingStatusBadge status={booking.status} />
          ) : null}
        </SectionBanner>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <p className="m-0 px-1 text-[14.5px] leading-6 text-[#5F5F66]">
            {[whenLabel, placeLabel, `#${booking.id.slice(0, 8)}`]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {needsPayment || needsStartConfirm || canMessage ? (
            <div className="grid gap-2.5 sm:flex sm:flex-wrap">
              {needsPayment ? (
                <button className={pillPrimary} onClick={() => setShowPay(true)} style={pillPrimaryStyle} type="button">
                  Authorise payment
                </button>
              ) : null}
              {needsStartConfirm ? (
                <button className={pillPrimary} onClick={() => void confirmStart()} style={pillPrimaryStyle} type="button">
                  Start cleaning
                </button>
              ) : null}
              {canMessage ? (
                <Link className={pillOutline} href={`/messages/${booking.id}`}>
                  <MessageCircle aria-hidden className="h-4 w-4" />
                  Message cleaner
                </Link>
              ) : null}
            </div>
          ) : null}
        </div>
      </header>

      {error && !showCancel && !showPause ? (
        <ActionError message={error} title="Something went wrong" />
      ) : null}

      {onSafetyHold ? (
        <div className="rounded-[1.25rem] border border-[#f0c4b8] bg-[#fff7f2] px-5 py-4 text-sm text-[#7a3b28]">
          <p className="font-semibold">Safety review in progress</p>
          <p className="mt-1 leading-6">
            This booking is on hold while Mundoria reviews a safety alert.
            Check-in and completion stay paused until ops clear the hold. If you
            are in danger, call 999.
          </p>
        </div>
      ) : null}

      {booking.status === "cancelled" && booking.payment_preauth_failed_at ? (
        <div className="rounded-[1.25rem] border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-950">
          <p className="font-semibold">Cancelled: payment hold failed</p>
          <p className="mt-1 leading-6">
            {booking.cancellation_reason ??
              "We could not place a payment hold on your card, so this booking was cancelled free of charge. Update your payment method and book again when you are ready."}
          </p>
          {booking.payment_status === "unpaid" &&
          new Date(`${booking.scheduled_date}T${String(booking.scheduled_start_time).slice(0, 5)}:00`).getTime() >
            Date.now() + 3 * 3600_000 ? (
            // Still time before the visit: update the card and restore it.
            <Link
              className="mt-3 inline-flex min-h-11 items-center rounded-full bg-[#1c133b] px-5 font-semibold text-white"
              href={`/booking/${booking.id}/restore`}
            >
              Update card and restore booking
            </Link>
          ) : (
            <Link
              className="mt-3 inline-flex font-semibold underline-offset-2 hover:underline"
              href="/booking/new"
            >
              Book again
            </Link>
          )}
        </div>
      ) : waitingForCleaner ? (
        <LookingForCleanerCard
          confirmByLabel={confirmByLabel}
          protectedBooking={Boolean(
            (booking as { auto_cancel_exempt?: boolean }).auto_cancel_exempt,
          )}
        />
      ) : null}

      {booking.status === "awaiting_payment" &&
      !booking.payment_preauth_failed_at ? (
        <div className="rounded-[1.25rem] border border-[#e4daf5] bg-white px-5 py-4 text-sm text-[#5a5470]">
          <p className="font-semibold text-[#1c133b]">Your cleaner has accepted</p>
          <p className="mt-1 leading-6">
            {holdAtLabel
              ? `We’ll confirm your visit when we place the card hold on ${holdAtLabel}. You don’t need to do anything.`
              : "We’re placing the card hold now to confirm your visit. You don’t need to do anything."}
          </p>
        </div>
      ) : null}

      {booking.payment_preauth_failed_at &&
      booking.status !== "cancelled" ? (
        <div className="rounded-[1.25rem] border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-950">
          <p className="font-semibold">Payment hold needs attention</p>
          <p className="mt-1 leading-6">
            {booking.payment_preauth_failure_reason ??
              "We could not authorise your card for this visit. Update your payment method so we can complete the hold before the clean."}
          </p>
          <Button
            className="mt-3 min-h-11 rounded-full"
            onClick={() => setShowPay(true)}
            size="sm"
          >
            Update card
          </Button>
        </div>
      ) : null}

      {needsPayment ? (
        <div className="rounded-[1.25rem] border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-950">
          <p className="font-semibold">
            {paymentStatusLabel(booking.payment_status, { hasPaymentMethod })}
          </p>
          <p className="mt-1 leading-6">
            {paymentStatusDescription(booking.payment_status, {
              hasPaymentMethod,
              holdOpenHours,
            })}{" "}
            <Link
              className="font-semibold underline-offset-2 hover:underline"
              href={PAYMENT_HELP_HREF}
            >
              How payment works
            </Link>
          </p>
          <Button
            className="mt-3 min-h-11 rounded-full"
            onClick={() => setShowPay(true)}
            size="sm"
          >
            Save card for {formatMoney(booking.amount_total ?? 0)}
          </Button>
        </div>
      ) : null}

      {booking.booking_protected &&
      cleanerVisible &&
      ["confirmed", "cleaner_en_route"].includes(booking.status) ? (
        <Notice
          body="Backup professionals are ready if anything changes. You won’t see operational detail, just a protected booking."
          title="Your booking is protected"
        />
      ) : null}
      {/* One banner for the stage the visit is at now, each closable. */}
      {cleanerVisible &&
      booking.previous_cleaner_id &&
      booking.cleaner &&
      ["awaiting_payment", "confirmed", "cleaner_en_route"].includes(booking.status) ? (
        <Notice
          body={`${booking.cleaner.full_name.split(" ")[0]} is now assigned to your clean.`}
          dismissKey={`cleaner-changed:${booking.id}:${booking.cleaner_id}`}
          title="Your cleaning professional has changed"
        />
      ) : null}

      {booking.status === "in_progress" ? (
        <Notice
          body="Your cleaner has arrived and checked in."
          dismissKey={`started:${booking.id}`}
          title="Cleaning has started"
        />
      ) : null}
      {booking.status === "awaiting_customer_confirmation" ? (
        <Notice
          body="Your cleaner has checked out. Please review the completed job."
          dismissKey={`complete:${booking.id}`}
          title="Cleaning complete"
        />
      ) : null}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(17rem,0.85fr)] lg:gap-6">
        <div className="space-y-4">
          <BookingOverview booking={booking} />

          {receiptAvailable(booking) ? (
            <div>
              <a className={`${pillOutline} w-full sm:w-auto`} download href={`/api/bookings/${booking.id}/invoice`}>
                Download invoice
              </a>
            </div>
          ) : null}
          <BookingDocuments bookingId={booking.id} />
        </div>

        <aside className="space-y-4">
          <VisitStatusCard
            booking={booking}
            cleanerVisible={cleanerVisible}
            holdAtLabel={holdAtLabel}
          />
          <ManageBooking
            accessInstructions={(booking as { access_instructions?: string | null }).access_instructions ?? null}
            bookingId={booking.id}
            canEditAccess={ACCESS_EDITABLE.includes(booking.status)}
            rows={manageRows}
          />
          <NeedAHand />
        </aside>
      </div>

      {booking.status === "cleaner_en_route" &&
      booking.cleaner_live_latitude !== null &&
      booking.cleaner_live_longitude !== null &&
      destination ? (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Cleaner en route</h2>
          <CleanerMap
            cleaner={{
              lat: Number(booking.cleaner_live_latitude),
              lng: Number(booking.cleaner_live_longitude),
            }}
            destination={destination}
          />
        </section>
      ) : null}

      {["awaiting_customer_confirmation", "completed"].includes(booking.status) &&
      checklistItems.length > 0 &&
      !hasCompletionConfirmation ? (
        <CompletionChecklistConfirmation
          bookingId={booking.id}
          items={checklistItems}
          onConfirmed={() => {
            setBooking((current) => ({ ...current, status: "completed" }));
            router.refresh();
          }}
        />
      ) : null}

      {booking.status === "completed" && booking.cleaner_id ? (
        <section className="rounded-[22px] bg-white p-4 sm:p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between sm:gap-5">
            <div className="min-w-0">
              <h2 className="m-0 text-[18px] font-semibold tracking-[-0.02em] text-[#1E1848] sm:text-[20px]">
                How was your clean?
              </h2>
              <p className="m-0 mt-1 text-[14px] leading-5 text-[#5F5F66]">
                Tell us how the clean went.
              </p>
            </div>
            {!rating ? (
              <button
                className="inline-flex h-10 shrink-0 items-center justify-center rounded-full px-5 text-[14px] font-semibold text-white transition hover:brightness-110"
                onClick={() => setShowRating(true)}
                style={{ background: "linear-gradient(90deg,#524096 0%,#8072B1 100%)" }}
                type="button"
              >
                Leave a rating
              </button>
            ) : null}
          </div>

          {ratedMood ? (
            <div className="mt-4 rounded-[18px] bg-[#F3F4F6] p-4">
              <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#524096]/70">
                Your rating
              </p>
              <div className="mt-2.5 flex items-start gap-3">
                <span className="text-[28px] leading-none">{ratedMood.emoji}</span>
                <div className="min-w-0">
                  <p className="m-0 text-[16px] font-semibold text-[#1E1848]">
                    {ratedMood.label}
                  </p>
                  <p className="m-0 mt-0.5 text-[13.5px] leading-5 text-[#5F5F66]">
                    {ratedMood.description}
                  </p>
                  {rating?.comment ? (
                    <p className="m-0 mt-2 text-[13.5px] leading-5 text-[#3d3a48]">
                      “{rating.comment}”
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {tipOpen ? (
        <TipPanel
          bookingId={booking.id}
          initiallyCollapsed={tipStartsCollapsed}
          onTipped={() => router.refresh()}
        />
      ) : null}

      {editing ? (
        <EditBookingDialog bookingId={booking.id} focus={editing} onClose={() => setEditing(null)} />
      ) : null}

      {showPause ? (
        <ConfirmModal
          action="Pause visits"
          confirmDisabled={!pauseStart || !pauseEnd || pauseEnd < pauseStart}
          description="Pick the first and last day you will be away. Visits in between are skipped, then the regular clean carries on by itself."
          onCancel={() => setShowPause(false)}
          onConfirm={() => void pauseSeries()}
          title="Pause this regular clean"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium">
              Start
              <DatePickerField
                className="mt-1"
                onChange={setPauseStart}
                triggerClassName="h-11 rounded-xl"
                value={pauseStart}
              />
            </label>
            <label className="text-sm font-medium">
              End
              <DatePickerField
                className="mt-1"
                min={pauseStart || undefined}
                onChange={setPauseEnd}
                triggerClassName="h-11 rounded-xl"
                value={pauseEnd}
              />
            </label>
          </div>
          {error ? (
            <div className="mt-2">
              <ActionError message={error} title="Couldn’t pause this clean" />
            </div>
          ) : null}
        </ConfirmModal>
      ) : null}

      {showCancel ? (
        <ConfirmModal
          action="Confirm cancellation"
          confirmDisabled={reason.trim().length < 3 || !cancelScope}
          description={
            cancelScope === "series"
              ? "Every upcoming clean in this regular clean is cancelled and no new ones are booked. Eligible refunds go to your original payment method."
              : feePreview.feePence <= 0
              ? `Free cancellation. You’re more than ${freeCancelHours} hours before the visit. Eligible refunds go to your original payment method.`
              : feePreview.feePence >= Number(booking.amount_total ?? 0)
                ? `Within ${freeCancelHours} hours of the visit, the full booking amount is retained. Tell us why you’re cancelling.`
                : `A ${formatMoney(feePreview.feePence)} cancellation fee applies. The rest is refunded to your original payment method.`
          }
          onCancel={() => setShowCancel(false)}
          onConfirm={cancelBooking}
          title={booking.is_recurring ? "Skip this clean or end your regular clean?" : "Cancel this booking?"}
        >
          {booking.is_recurring ? (
            <div className="mb-3 grid gap-2 text-sm">
              <label className="flex items-start gap-2">
                <input
                  checked={cancelScope === "visit"}
                  name="cancel-scope"
                  onChange={() => setCancelScope("visit")}
                  type="radio"
                />
                <span>
                  <span className="font-semibold">Skip this clean only</span>
                  <span className="block text-[#5a5470]">Your regular clean carries on with the next visit.</span>
                </span>
              </label>
              <label className="flex items-start gap-2">
                <input
                  checked={cancelScope === "series"}
                  name="cancel-scope"
                  onChange={() => setCancelScope("series")}
                  type="radio"
                />
                <span>
                  <span className="font-semibold">End my regular clean</span>
                  <span className="block text-[#5a5470]">Cancel this and every upcoming clean. No new cleans are booked.</span>
                </span>
              </label>
            </div>
          ) : null}
          <p className="mb-3 text-sm leading-6 text-[#5a5470]">
            Full policy:{" "}
            <Link
              className="font-semibold text-[#6a45b8] underline-offset-2 hover:underline"
              href={FAQ_LINKS.cancellationFee}
            >
              cancellation fees
            </Link>
            {" · "}
            <Link
              className="font-semibold text-[#6a45b8] underline-offset-2 hover:underline"
              href={FAQ_LINKS.refundOnCancel}
            >
              refunds
            </Link>
            .
          </p>
          <textarea
            autoFocus
            className="min-h-24 w-full rounded-2xl border border-[#d9ccef] bg-white px-4 py-3 text-sm text-[#1c133b] outline-none ring-[#6a45b8] placeholder:text-[#6f6a82] focus:ring-2"
            onChange={(event) => setReason(event.target.value)}
            placeholder="Tell us why you’re cancelling"
            value={reason}
          />
          {canChangePro ? (
            <p className="mt-2 text-sm leading-6 text-[#5a5470]">
              Just want a different cleaner?{" "}
              <button
                className="font-semibold text-[#6a45b8] underline-offset-2 hover:underline"
                onClick={() => {
                  setShowCancel(false);
                  void changePro();
                }}
                type="button"
              >
                Change cleaner instead
              </button>{" "}
              and keep your booking.
            </p>
          ) : null}
          {error ? (
            <div className="mt-2">
              <ActionError message={error} title="Couldn’t cancel this booking" />
            </div>
          ) : null}
        </ConfirmModal>
      ) : null}

      {showPay ? (
        <FollowOnPayModal
          amount={Number(booking.amount_total ?? 0)}
          bookingId={booking.id}
          onClose={() => setShowPay(false)}
          onPaid={() => {
            setShowPay(false);
            success({
              kind: "sent",
              title: "Card saved",
              note: "We’re looking for your cleaner, you’ll see confirmation once they accept.",
            });
            router.refresh();
          }}
        />
      ) : null}

      {showReschedule ? (
        <RescheduleModal
          bookingId={booking.id}
          durationHours={booking.estimated_duration_hours ?? 2}
          initialDate={booking.scheduled_date}
          initialTime={booking.scheduled_start_time}
          onClose={() => setShowReschedule(false)}
          onSaved={({ date, time }) => {
            setShowReschedule(false);
            setBooking((current) => ({
              ...current,
              scheduled_date: date,
              scheduled_start_time: time,
            }));
            success({
              kind: "sent",
              title: "Visit rescheduled",
              note: "Your cleaner will be asked to confirm the new time if already assigned.",
            });
            router.refresh();
          }}
        />
      ) : null}

      {showRating && booking.cleaner_id ? (
        <Modal title="Rate your clean" onClose={() => setShowRating(false)}>
          <RatingForm
            bookingId={booking.id}
            cleanerId={booking.cleaner_id}
            customerId={customerId}
            onSubmitted={(submitted) => {
              setRating(submitted);
              setShowRating(false);
              success({
                kind: "sent",
                title: "Thanks for the rating",
                note: "Your cleaner will see the feedback.",
              });
              router.refresh();
            }}
          />
        </Modal>
      ) : null}

      {showDispute ? (
        <Modal title="Report an issue" onClose={() => setShowDispute(false)}>
          <GuidedDisputeForm
            bookingId={booking.id}
            onSubmitted={() => {
              setShowDispute(false);
              success({
                kind: "sent",
                title: "Issue reported",
                note: "Our team will take a look and get back to you.",
              });
              router.refresh();
            }}
          />
        </Modal>
      ) : null}

      <SafetyAlertSheet
        bookingId={booking.id}
        onClose={() => setShowSafety(false)}
        onSubmitted={() => {
          setBooking((current) => ({
            ...current,
            safety_hold_at: new Date().toISOString(),
          }));
          success({
            kind: "sent",
            title: "Safety alert sent",
            note: "Mundoria has been notified. Call 999 if you are still in danger.",
          });
          router.refresh();
        }}
        open={showSafety}
        role="customer"
        scheduledDate={booking.scheduled_date}
        status={booking.status}
        supportHref="/help"
      />
    </div>
  );
}

function LookingForCleanerCard({
  confirmByLabel,
}: {
  confirmByLabel: string | null;
  protectedBooking?: boolean;
}) {
  const steps = [
    { label: "Booked", state: "done" as const },
    { label: "Finding a cleaner", state: "current" as const },
    { label: "Confirmed", state: "next" as const },
  ];

  return (
    <section className="overflow-hidden rounded-2xl border border-[#e6e8ee] bg-white">
      <div className="flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-[#a8482b]">
            <span className="h-2 w-2 rounded-full bg-[#d4694a]" />
            Finding your cleaner
          </p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-[#1c133b] sm:text-2xl">
            We are looking for your cleaner
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-[#5c6570]">
            We’re arranging your clean and finding the right cleaner for your
            booking. We’ll email you as soon as your cleaner is confirmed. If
            we’re unable to fulfil your booking, we’ll let you know, and you
            won’t be charged.
          </p>
        </div>
        <div className="rounded-2xl bg-[#f7f4fb] px-4 py-3.5 sm:px-5 lg:min-w-[17rem] lg:text-right">
          <p className="text-xs font-medium text-[#6f6a82]">
            {confirmByLabel ? "Cleaner confirmed by" : "Confirmation"}
          </p>
          <p className="mt-1 text-base font-semibold leading-6 text-[#312c79] sm:text-lg">
            {confirmByLabel ?? "We’ll email you as soon as a cleaner accepts."}
          </p>
        </div>
      </div>
      <ol className="grid grid-cols-3 border-t border-[#eef0f4]">
        {steps.map((step) => (
          <li className="px-2 py-3.5 text-center sm:py-4" key={step.label}>
            <span
              className={cn(
                "mx-auto flex h-6 w-6 items-center justify-center rounded-full",
                step.state === "done" && "bg-[#312c79] text-white",
                step.state === "current" &&
                  "bg-[#fff1ea] text-[#d4694a] ring-2 ring-[#d4694a]",
                step.state === "next" && "bg-[#f3f4f6] text-[#9aa1ab]",
              )}
            >
              {step.state === "done" ? (
                <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
              )}
            </span>
            <span
              className={cn(
                "mt-2 block text-[11px] font-medium leading-4 sm:text-xs",
                step.state === "next" ? "text-[#9aa1ab]" : "text-[#1c133b]",
              )}
            >
              {step.label}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Modal({
  children,
  onClose,
  title,
}: {
  children: React.ReactNode;
  onClose: () => void;
  title: string;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-[22px] bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl sm:rounded-[22px] sm:p-6 sm:pb-6">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 className="m-0 min-w-0 break-words text-[18px] font-semibold tracking-[-0.02em] text-[#1E1848] sm:text-[20px]">
            {title}
          </h2>
          <Button
            className="h-11 w-11 shrink-0"
            onClick={onClose}
            size="icon"
            variant="ghost"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Notice({
  body,
  dismissKey,
  title,
}: {
  body: string;
  dismissKey?: string;
  title: string;
}) {
  const storageKey = dismissKey ? `mundoria:notice:${dismissKey}` : null;
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (storageKey && window.localStorage.getItem(storageKey)) setHidden(true);
  }, [storageKey]);
  if (hidden) return null;
  return (
    <div
      className="flex items-start gap-3 rounded-[14px] px-4 py-3.5"
      role="status"
      style={{ background: "#ECE8F6" }}
    >
      <span
        aria-hidden
        className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#524096] text-white"
      >
        <Bell className="h-4 w-4" strokeWidth={2} />
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="m-0 text-[14.5px] font-semibold leading-snug text-[#1E1848]">{title}</p>
        <p className="m-0 mt-1 text-[13.5px] leading-5 text-[#5F5F66]">{body}</p>
      </div>
      {storageKey ? (
        <button
          aria-label="Dismiss"
          className="-mr-1 -mt-0.5 rounded-full p-1.5 text-[#6B6B70] transition hover:bg-white/70 hover:text-[#524096]"
          onClick={() => {
            window.localStorage.setItem(storageKey, "1");
            setHidden(true);
          }}
          type="button"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}
