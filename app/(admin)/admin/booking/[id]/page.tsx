import { AdminExtraTime } from "@/components/shared/extra-time";
import type { ExtraTimeRow } from "@/lib/bookings/extra-time";
import { agreedExtraTimePayPence } from "@/lib/bookings/extra-time-totals";
import { PagedSimpleTable } from "@/components/admin/paged-simple-table";
import { DOC_TYPE_LABELS } from "@/lib/finance-docs/issue";
import { filterCleanersForBooking, sameAudience } from "@/lib/matching/seed-accounts";
import Link from "next/link";
import { notFound } from "next/navigation";

import { BookingActions } from "@/components/admin/booking-actions";
import { BookingTestLabel } from "@/components/admin/booking-test-label";
import { BookingEvidenceSection } from "@/components/admin/booking-evidence-section";
import { BookingLinkedCases } from "@/components/admin/booking-linked-cases";
import { DuplicateBooking } from "@/components/admin/duplicate-booking";
import { MatchingControls } from "@/components/admin/matching-controls";
import { ReplaceCleanerPanel } from "@/components/admin/replace-cleaner-panel";
import { ReinstateBooking } from "@/components/admin/reinstate-booking";
import { BookingEditPanel } from "@/components/admin/booking-edit-panel";
import { bookingEditPanelProps, type EditablePanelBooking } from "@/lib/admin/booking-edit-props";
import {
  adminBookingClassification,
  BOOKING_CLASSIFICATION_LABELS,
  BOOKING_TEST_MARKED,
  loadBookingTestMark,
} from "@/lib/admin/booking-classification";
import { BookingEmailLog, type EmailLogEntry } from "@/components/admin/booking-email-log";
import { BookingEditHistory, type HistoryEntry } from "@/components/admin/booking-edit-history";
import { RESET_REASON_PREFIX, undoableEditId } from "@/lib/bookings/undo-booking-edit";
import {
  FULLY_EDITABLE_STATUSES,
  NOTES_ONLY_STATUSES,
} from "@/lib/admin/booking-edit";
import { Chips, DetailSection } from "@/components/admin/detail-section";
import { humanize, poundsFromPence, ukDateTime } from "@/lib/admin/format";
import { MatchingDecisionLog } from "@/components/admin/matching-decision-log";
import { BookingSummaryCard } from "@/components/customer/booking-basket";
import {
  frequencyLabelForBooking,
  petsFromNotes,
} from "@/lib/customer/booking-flow";
import {
  LEGACY_SCHEDULE_MULTIPLIERS,
  loadServicePricing,
} from "@/lib/customer/pricing-config";
import { hourlyRatePence } from "@/lib/customer/rate-card";
import { loadMatchingList } from "@/lib/matching/emergency-list";
import {
  bookingServiceName,
  estimatePriceBreakdown,
  formatHourlyRate,
  formatMoney,
  formatServiceName,
  SERVICE_ADD_ONS,
  standardLabel,
} from "@/lib/customer/services";
import { PaymentConsole } from "@/components/admin/payment-console";
import { CleanerPayPanel } from "@/components/admin/cleaner-pay-panel";
import { bookedDurationHours, cleanerHourlyPay, paidCleanerHours } from "@/lib/payments/cleaner-pay";
import { requireAdmin } from "@/lib/admin/auth";
import { hasPermission } from "@/lib/admin/permissions";
import { availableTransitions } from "@/lib/bookings/transitions";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminRolesOf } from "@/types/auth";
import type { Address, OfficeSpaceDraft } from "@/types/customer";

export default async function AdminBookingPage({ params }: { params: { id: string } }) {
  const admin = createAdminClient();
  const [
    { data: booking },
    { data: matching },
    { data: timeline },
    { data: messages },
    { data: cleaners },
    { data: addOns, error: addOnsError },
    { data: team },
    { data: offers },
    reserves,
    { data: draftRow },
    { data: testMark, error: testMarkError },
  ] = await Promise.all([
    admin.from("bookings").select("*,address:addresses(*),customer:profiles!bookings_customer_id_fkey(full_name,email,phone),cleaner:profiles!bookings_cleaner_id_fkey(full_name,email,phone)").eq("id", params.id).single(),
    admin.from("matching_decisions").select("*").eq("booking_id", params.id).order("created_at"),
    admin.from("booking_status_history").select("*").eq("booking_id", params.id).order("created_at"),
    admin.from("messages").select("*,sender:profiles!messages_sender_id_fkey(full_name)").eq("booking_id", params.id).order("created_at"),
    admin.from("profiles").select("id,full_name,email,cleaner_profiles!cleaner_profiles_id_fkey!inner(status)").eq("role", "cleaner").in("cleaner_profiles.status", ["certified", "active"]),
    admin.from("booking_add_ons").select("*").eq("booking_id", params.id).order("created_at"),
    admin.from("booking_team_members").select("cleaner_id").eq("booking_id", params.id),
    admin
      .from("cleaner_job_responses")
      .select("cleaner_id,expires_at,responded_at,response")
      .eq("booking_id", params.id)
      .order("offered_at", { ascending: false })
      .limit(5),
    loadMatchingList(params.id),
    admin
      .from("booking_drafts")
      .select("created_at,prepared_at,prepared_by,marketing_opt_in")
      .eq("completed_booking_id", params.id)
      .maybeSingle(),
    loadBookingTestMark(admin, params.id),
  ]);
  if (!booking) notFound();
  const bookingAccountClass = adminBookingClassification(booking.customer_id, booking.customer?.email);
  const manuallyMarkedAsTest = testMark?.action === BOOKING_TEST_MARKED;
  const bookingClass = manuallyMarkedAsTest && bookingAccountClass === "customer" ? "test" : bookingAccountClass;
  // ADM-04.02: the status control only offers transitions the guarded
  // transition service allows from here; management may also override
  // evidence guards (audited server-side).
  const adminAuth = await requireAdmin();
  const canOverrideStatus = adminAuth
    ? adminRolesOf(adminAuth.profile).includes("management")
    : false;
  const canRefundMoney = adminAuth
    ? hasPermission(adminRolesOf(adminAuth.profile), "refunds:execute")
    : false;
  const canChangeCleanerPay = adminAuth
    ? hasPermission(adminRolesOf(adminAuth.profile), "payouts:execute")
    : false;
  const [cleanerPayoutItems, fixedCleanerPayments] = await Promise.all([
    admin.from("payout_items").select("kind,amount", { count: "exact" }).eq("booking_id", params.id).neq("kind", "tip"),
    admin.from("booking_cleaner_pay_overrides").select("pay_pence").eq("booking_id", params.id),
  ]);
  const fixedPayments = (fixedCleanerPayments.data ?? []).map((row) => Number(row.pay_pence));
  const statusOptions = availableTransitions(booking);
  const [{ data: promo }, { data: preferredCleaner }, { data: preparer }, { data: redeemedCallback }, { data: cancelledBy }] = await Promise.all([
    booking.promo_code_id
      ? admin.from("promo_codes").select("code").eq("id", booking.promo_code_id).maybeSingle()
      : Promise.resolve({ data: null }),
    booking.preferred_cleaner_id
      ? admin.from("profiles").select("id,full_name").eq("id", booking.preferred_cleaner_id).maybeSingle()
      : Promise.resolve({ data: null }),
    draftRow?.prepared_by
      ? admin.from("profiles").select("full_name").eq("id", draftRow.prepared_by).maybeSingle()
      : Promise.resolve({ data: null }),
    admin
      .from("callback_leads")
      .select("id,source")
      .eq("offer_redeemed_booking_id", params.id)
      .maybeSingle(),
    booking.cancelled_by
      ? admin.from("profiles").select("id,full_name,role").eq("id", booking.cancelled_by).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const namedCleanerIds = Array.from(
    new Set(
      [
        ...(matching ?? [])
          .filter((item) =>
            [
              "admin_override_assignment",
              "emergency_list_promoted",
              "offer_accepted",
              "selected",
            ].includes(item.decision),
          )
          .map((item) => item.cleaner_id),
        ...reserves.map((item) => item.cleaner_id),
      ].filter((id): id is string => Boolean(id)),
    ),
  );
  const decisionNames = await loadCleanerNames(admin, namedCleanerIds);
  // Older history can include test (seed) cleaners from before seed isolation;
  // only show cleaners who could actually work this booking.
  const audienceCleanerIds = new Set(
    await filterCleanersForBooking(
      admin,
      params.id,
      Array.from(
        new Set(
          (matching ?? [])
            .map((item) => item.cleaner_id as string | null)
            .filter((id): id is string => Boolean(id)),
        ),
      ),
    ),
  );
  const openOffer = (offers ?? []).find(
    (offer) =>
      !offer.responded_at &&
      offer.expires_at &&
      new Date(offer.expires_at).getTime() > Date.now(),
  );
  const liveAddress = (booking.address ?? null) as Address | null;
  const editable = (FULLY_EDITABLE_STATUSES as readonly string[]).includes(booking.status);
  const notesOnly = (NOTES_ONLY_STATUSES as readonly string[]).includes(booking.status);
  const { data: customerAddresses } =
    editable || notesOnly
      ? await admin
          .from("addresses")
          .select("id,address_line_1,address_line_2,city,postcode")
          .eq("customer_id", booking.customer_id)
      : { data: null };
  const editPanel = bookingEditPanelProps({
    addOnIds: (addOns ?? []).map((row) => String(row.add_on_id)),
    addresses: customerAddresses ?? [],
    booking: { ...booking, address: liveAddress } as EditablePanelBooking,
  });
  const [{ data: editRows }, { data: actionRows }, { data: emailRows }] = await Promise.all([
    admin
      .from("booking_edits")
      .select("id,actor_type,actor_id,reason,changes,undo_of,undone_at,created_at")
      .eq("booking_id", params.id)
      .order("created_at", { ascending: false }),
    admin
      .from("admin_action_logs")
      .select("id,admin_id,action,reason,metadata,created_at")
      .eq("entity_type", "booking")
      .eq("entity_id", params.id)
      // Edits and undos are shown from booking_edits, with their changes.
      .not("action", "in", "(edit_booking,undo_booking_edit,reset_booking)")
      .order("created_at", { ascending: false }),
    admin
      .from("email_log")
      .select(
        "id,channel,subject,template,status,error,user_id,recipient_email,recipient_phone,created_at",
      )
      .eq("booking_id", params.id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  const { data: financialDocs } = await admin
    .from("financial_documents")
    .select("id,doc_type,number,issued_at,total_pence,cleaner_id")
    .eq("booking_id", params.id)
    .order("issued_at");
  const emailUserIds = Array.from(
    new Set((emailRows ?? []).map((row) => row.user_id as string | null).filter((id): id is string => Boolean(id))),
  );
  const { data: emailPeople } = emailUserIds.length
    ? await admin.from("profiles").select("id,full_name,role").in("id", emailUserIds)
    : { data: [] as Array<{ full_name: string | null; id: string; role: string | null }> };
  const emailPeopleById = new Map((emailPeople ?? []).map((row) => [row.id as string, row]));
  const emailEntries: EmailLogEntry[] = (emailRows ?? []).map((row) => {
    const person = row.user_id ? emailPeopleById.get(row.user_id as string) : undefined;
    return {
      channel: (row.channel as string | null) ?? "email",
      createdAt: row.created_at as string,
      error: row.error as string | null,
      id: row.id as string,
      recipient: person
        ? `${person.full_name || "Unknown"} (${person.role ?? "account"})`
        : String(row.recipient_email ?? row.recipient_phone ?? "Unknown"),
      status: row.status as string,
      subject: String(row.subject || row.template),
    };
  });
  const historyNames = await loadCleanerNames(
    admin,
    Array.from(
      new Set(
        [
          ...(editRows ?? []).map((row) => row.actor_id as string | null),
          ...(actionRows ?? []).map((row) => row.admin_id as string | null),
        ].filter((id): id is string => Boolean(id)),
      ),
    ),
  );
  const historyEntries: HistoryEntry[] = [
    ...(editRows ?? []).map((row) => ({
      changes: (row.changes ?? []) as HistoryEntry["changes"],
      createdAt: row.created_at as string,
      id: row.id as string,
      kind: (row.undo_of ? "undo" : "edit") as HistoryEntry["kind"],
      reason: row.actor_type === "customer" ? null : (row.reason as string | null),
      title: row.undo_of
        ? String(row.reason ?? "").startsWith(RESET_REASON_PREFIX)
          ? "Reset to the original booking"
          : "Edit undone"
        : row.actor_type === "customer"
          ? "Customer changed the booking"
          : "Admin edited the booking",
      undoneAt: row.undone_at as string | null,
      who: `${(row.actor_id && historyNames[row.actor_id as string]) || "Unknown"}${
        row.actor_type === "customer" ? " (customer)" : " (admin)"
      }`,
    })),
    ...(actionRows ?? []).map((row) => {
      const meta = (row.metadata ?? {}) as { changes?: HistoryEntry["changes"]; status?: string | null };
      return {
        changes: row.action === "correct_address" && Array.isArray(meta.changes) ? meta.changes : [],
        createdAt: row.created_at as string,
        id: row.id as string,
        kind: "action" as const,
        reason: row.reason as string | null,
        title:
          row.action === "status" && meta.status
            ? `Status set to ${humanize(meta.status)}`
            : row.action === "correct_address"
              ? "Address corrected"
              : humanize(String(row.action)),
        undoneAt: null,
        who: `${(row.admin_id && historyNames[row.admin_id as string]) || "Unknown"} (admin)`,
      };
    }),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const undoableId =
    editable || notesOnly
      ? undoableEditId(
          (editRows ?? []).map((row) => ({
            id: row.id as string,
            undo_of: row.undo_of as string | null,
            undone_at: row.undone_at as string | null,
          })),
        )
      : null;
  // Prefer the rooms captured when this booking was made; older bookings
  // (before the snapshot) fall back to the address as it is today.
  const hasSnapshot = booking.booked_num_bedrooms != null || booking.booked_num_bathrooms != null;
  const address = liveAddress
    ? ({
        ...liveAddress,
        num_bathrooms: booking.booked_num_bathrooms ?? liveAddress.num_bathrooms,
        num_bedrooms: booking.booked_num_bedrooms ?? liveAddress.num_bedrooms,
        num_other_rooms: booking.booked_num_other_rooms ?? liveAddress.num_other_rooms,
        property_type: booking.booked_property_type ?? liveAddress.property_type,
      } as Address)
    : null;
  const addOnRows = addOns ?? [];
  const durationHours =
    booking.estimated_duration_hours != null
      ? Number(booking.estimated_duration_hours)
      : null;
  const offerHours =
    booking.offer_free_hours != null ? Number(booking.offer_free_hours) : 0;
  const notes = booking.special_instructions?.trim() || "";
  const extraNotes = leftoverCustomerNotes(notes);
  const conditionLabel = propertyConditionLabel(booking.property_condition);
  const officeHours =
    booking.service_type === "office" && booking.cleaner_hours != null
      ? Number(booking.cleaner_hours)
      : null;
  const allocated = booking.allocated_cleaners ?? 1;
  const recommendation =
    booking.recommendation_outcome &&
    booking.recommendation_outcome !== "not_shown"
      ? `${booking.recommendation_outcome.replaceAll("_", " ")}${
          booking.recommended_service_type
            ? ` → ${formatServiceName(booking.recommended_service_type)}`
            : ""
        }`
      : null;
  const extraRows: [string, string][] = [
    booking.recently_moved != null
      ? ["Moving in or out", booking.recently_moved ? "Yes (from the service chosen)" : "No"]
      : null,
    conditionLabel ? ["Access / first-clean need", conditionLabel] : null,
    allocated > 1 ? ["Cleaners on this visit", String(allocated)] : null,
    officeHours != null
      ? [
          "Cleaner-hours",
          officeHours.toFixed(1).replace(/\.0$/, ""),
        ]
      : null,
    recommendation ? ["Recommendation", recommendation] : null,
    extraNotes ? ["Customer notes", extraNotes] : null,
  ].filter((row): row is [string, string] => Boolean(row));
  const { data: extraTime, error: extraTimeError } = await admin
    .from("booking_time_extensions").select("id,minutes,amount_pence,reason,status,created_at,decided_at,charged_at").eq("booking_id", params.id).order("created_at", { ascending: false });
  const pricing = await loadServicePricing();
  const bookedHours = bookedDurationHours(durationHours, extraTime ?? []);
  const sessionHours = Math.max(0, bookedHours - offerHours);
  const cleanerPay = cleanerHourlyPay({
    addOnIds: addOnRows.map((row) => row.add_on_id),
    hourlyRatePence: booking.cleaner_hourly_rate_pence,
    standardRatePence: booking.cleaner_standard_rate_pence,
    serviceType: booking.service_type,
  });
  const recordedExtraPay = (cleanerPayoutItems.data ?? []).filter((item) => item.kind === "extra_time");
  const extraCleanerPence = agreedExtraTimePayPence(
    extraTime ?? [],
    cleanerPay.total,
    recordedExtraPay.length ? recordedExtraPay.reduce((sum, item) => sum + Number(item.amount), 0) : undefined,
  );
  const extraCleanerPayUnavailable = Boolean(
    cleanerPayoutItems.error || fixedCleanerPayments.error || addOnsError || extraTimeError,
  );
  const priceBooking = (
    legacyFreeExtraTime: boolean,
    legacySchedule = false,
  ) =>
    address
      ? estimatePriceBreakdown(
          booking.service_type,
          address,
          booking.cleaning_standard ?? "enhanced",
          addOnRows
            .map((row) => row.add_on_id)
            .filter((id): id is string => Boolean(id)),
          {
            date: booking.scheduled_date,
            time: booking.scheduled_start_time,
          },
          {
            durationHours: sessionHours || null,
            legacyFreeExtraTime,
            offerFreeHours: offerHours,
            pricing: legacySchedule
              ? { ...pricing, schedule: LEGACY_SCHEDULE_MULTIPLIERS }
              : pricing,
            officeSpaces: (booking.commercial_spaces ?? undefined) as OfficeSpaceDraft[] | undefined,
            rooms: {
              bathrooms: address.num_bathrooms,
              bedrooms: address.num_bedrooms,
              otherRooms: address.num_other_rooms,
            },
          },
        )
      : null;
  // Older bookings keep their agreed price. Explain each with the rules that
  // actually produced it: before extra time was billed, and/or before the
  // early/evening/weekend surcharges were removed.
  const chargedTotal = Number(booking.amount_total ?? 0);
  const currentBreakdown = priceBooking(false);
  const explained = (
    [
      [true, false],
      [false, true],
      [true, true],
    ] as const
  )
    .map(([freeTime, schedule]) => ({
      breakdown: priceBooking(freeTime, schedule),
      freeTime,
    }))
    .find((candidate) => candidate.breakdown?.totalPence === chargedTotal);
  const pricedOnOlderRules = Boolean(
    currentBreakdown && currentBreakdown.totalPence !== chargedTotal && explained,
  );
  const breakdown = pricedOnOlderRules
    ? explained!.breakdown
    : currentBreakdown;
  const cleanerOptions = (cleaners ?? [])
    .filter((cleaner) => sameAudience(booking.customer?.email, cleaner.email))
    .map((cleaner) => ({
      id: cleaner.id,
      full_name: cleaner.full_name,
    }));
  return (
    <div className="min-w-0 space-y-5 sm:space-y-6">
      <div>
        <p className="break-all font-mono text-xs text-primary sm:text-sm">
          {booking.id}
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          {bookingServiceName(booking)}
        </h1>
      </div>
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-[1fr_.6fr]">
        <div className="space-y-4">
          <section className="rounded-xl border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold">People and status</h2>
              {bookingClass !== "customer" ? (
                <span className="rounded-full bg-[#EAE7F5] px-2.5 py-1 text-xs font-semibold text-[#524096]">
                  {BOOKING_CLASSIFICATION_LABELS[bookingClass]}
                </span>
              ) : null}
            </div>
            <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <p>
                <b>Customer:</b>{" "}
                <Link
                  className="font-semibold text-[#524096] hover:underline"
                  href={`/admin/customer/${booking.customer_id}`}
                >
                  {booking.customer?.full_name ?? "Customer"}
                </Link>
              </p>
              <p>
                <b>Cleaner:</b>{" "}
                {booking.cleaner_id ? (
                  <Link className="font-semibold text-[#524096] hover:underline" href={`/admin/cleaners/${booking.cleaner_id}`}>
                    {booking.cleaner?.full_name ?? "Cleaner"}
                  </Link>
                ) : (
                  "Unassigned"
                )}
                {booking.cleaner?.phone ? (
                  <a className="ml-2 text-[#524096] hover:underline" href={`tel:${booking.cleaner.phone}`}>
                    {booking.cleaner.phone}
                  </a>
                ) : null}
              </p>
              <p className="break-all">
                <b>Email:</b>{" "}
                {booking.customer?.email ? (
                  <a
                    className="text-[#524096] hover:underline"
                    href={`mailto:${booking.customer.email}`}
                  >
                    {booking.customer.email}
                  </a>
                ) : (
                  "-"
                )}
              </p>
              <p>
                <b>Phone:</b>{" "}
                {booking.customer?.phone ? (
                  <a
                    className="text-[#524096] hover:underline"
                    href={`tel:${booking.customer.phone}`}
                  >
                    {booking.customer.phone}
                  </a>
                ) : (
                  "-"
                )}
              </p>
              <p>
                <b>Status:</b> {booking.status.replaceAll("_", " ")}
              </p>
              <p>
                <b>Payment:</b> {booking.payment_status}
              </p>
            </div>
            {adminAuth && bookingAccountClass === "customer" && !testMarkError ? (
              <div className="mt-4">
                <BookingTestLabel bookingId={params.id} key={String(manuallyMarkedAsTest)} markedAsTest={manuallyMarkedAsTest} />
              </div>
            ) : null}
          </section>
          <BookingLinkedCases bookingId={params.id} />
          {booking.status === "cancelled" ? (
            <DetailSection
              description="Why this visit was cancelled, and when. Reinstating clears this from the booking; the reason stays in the audit trail."
              rows={[
                {
                  label: "Cancellation reason",
                  value: booking.cancellation_reason ?? "No reason recorded",
                  wide: true,
                },
                {
                  label: "Cancelled at",
                  value: booking.cancelled_at ? ukDateTime(booking.cancelled_at) : null,
                },
                {
                  label: "Cancelled by",
                  value: cancelledBy
                    ? `${cancelledBy.full_name ?? "Unknown"}${cancelledBy.role ? ` (${cancelledBy.role})` : ""}`
                    : booking.cancelled_by
                      ? "Unknown"
                      : "System / automatic",
                },
              ]}
              title="Cancellation"
            />
          ) : null}
          <BookingSummaryCard
            addOns={(
              breakdown?.addOns ??
              addOnRows.map((row) => ({
                amountPence: Number(row.amount ?? 0),
                id: row.add_on_id ?? row.label,
                label: row.label,
                ratePence: undefined as number | undefined,
              }))
            ).map((addOn) => ({
              amount: addOn.amountPence,
              detail: addOn.ratePence
                ? `${formatHourlyRate(addOn.ratePence)} × ${formatVisitHours(("hours" in addOn ? addOn.hours : undefined) ?? breakdown?.billableHours ?? sessionHours)}`
                : undefined,
              label: addOn.label,
            }))}
            address={address}
            amount={
              booking.amount_total != null ? Number(booking.amount_total) : null
            }
            bathrooms={address?.num_bathrooms ?? null}
            bedrooms={address?.num_bedrooms ?? null}
            alternateTimes={alternateTimesFromNotes(notes)}
            durationHint={
              officeHours != null
                ? `${officeHours.toFixed(1).replace(/\.0$/, "")} cleaner-hours`
                : breakdown && breakdown.visitHours !== breakdown.billableHours
                  ? `${formatVisitHours(breakdown.visitHours)} on site, ${formatVisitHours(breakdown.billableHours)} charged`
                  : offerHours > 0
                    ? `${formatVisitHours(offerHours)} free on this visit`
                    : null
            }
            durationHours={breakdown?.billableHours ?? durationHours}
            frequencyLabel={frequencyLabelForBooking({
              is_recurring: Boolean(booking.is_recurring),
              recurrence_pattern: booking.recurrence_pattern ?? null,
            })}
            hasPets={petsFromNotes(booking.special_instructions)}
            hourlyRatePence={
              breakdown?.ratePence ??
              hourlyRatePence(
                booking.service_type,
                booking.cleaning_standard ?? "enhanced",
                pricing,
              )
            }
            priorityAreas={booking.special_attention_areas ?? []}
            scheduledDate={booking.scheduled_date}
            scheduledTime={booking.scheduled_start_time}
            serviceLabel={bookingServiceName(booking)}
            standardLabel={standardLabel(booking.cleaning_standard ?? "enhanced")}
            title="What they booked"
          />
          {breakdown ? (
            <section className="rounded-xl border bg-card p-4 sm:p-5">
              <h2 className="font-semibold">How the price adds up</h2>
              <ul className="mt-4 space-y-2 text-sm">
                <li>
                  Cleaning {formatVisitHours(breakdown.billableHours)} ×{" "}
                  {formatHourlyRate(breakdown.ratePence)} ={" "}
                  {formatMoney(
                    Math.round(breakdown.billableHours * breakdown.ratePence),
                  )}
                </li>
                {breakdown.scheduleMult !== 1 && breakdown.scheduleLabel ? (
                  <li>
                    {breakdown.scheduleLabel} × {breakdown.scheduleMult} ={" "}
                    {formatMoney(breakdown.labourPence)}
                  </li>
                ) : null}
                {Number(booking.discount_pence ?? 0) > 0 ? (
                  <li>
                    {booking.offer_kind ? humanize(booking.offer_kind) : promo?.code ? `Code ${promo.code}` : "Discount"} = −
                    {formatMoney(Number(booking.discount_pence))}
                  </li>
                ) : null}
                {Number(booking.setup_fee_pence ?? 0) > 0 ? (
                  <li>Setup fee (first booking at this address) = {formatMoney(Number(booking.setup_fee_pence))}</li>
                ) : null}
                {breakdown.addOns
                  .filter((addOn) => addOn.amountPence > 0)
                  .map((addOn) => (
                    <li key={addOn.id}>
                      {addOn.label}
                      {addOn.ratePence
                        ? ` ${formatHourlyRate(addOn.ratePence)} × ${formatVisitHours(addOn.hours ?? breakdown.billableHours)}`
                        : ""}{" "}
                      = {formatMoney(addOn.amountPence)}
                    </li>
                  ))}
                <li>
                  <b>Total {formatMoney(booking.amount_total)}</b>
                </li>
              </ul>
            </section>
          ) : null}
          {extraRows.length ? (
            <section className="rounded-xl border bg-card p-4 sm:p-5">
              <h2 className="font-semibold">Also captured</h2>
              <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                {extraRows.map(([label, value]) => (
                  <p
                    className={
                      value.includes("\n") || value.length > 48
                        ? "sm:col-span-2 whitespace-pre-wrap"
                        : undefined
                    }
                    key={label}
                  >
                    <b>{label}:</b> {value}
                  </p>
                ))}
              </div>
            </section>
          ) : null}
          <DetailSection
            description="Parking, access, pets and products captured in the wizard."
            rows={[
              {
                label: "Parking / access (address)",
                value: address?.special_requirements ?? null,
                wide: true,
              },
              {
                label: "Access instructions",
                value: booking.access_instructions ?? null,
                wide: true,
              },
              {
                label: "Pets",
                value:
                  petsFromNotes(booking.special_instructions) === true
                    ? "Yes"
                    : petsFromNotes(booking.special_instructions) === false
                      ? "No"
                      : null,
              },
              {
                label: "Priority areas",
                value: (
                  <Chips items={booking.special_attention_areas ?? []} />
                ),
              },
              {
                label: "Products & equipment",
                value: (
                  <Chips
                    items={addOnRows
                      .map((row) => {
                        const id = row.add_on_id as string | null;
                        if (!id) return row.label as string;
                        const known = SERVICE_ADD_ONS.find((item) => item.id === id);
                        return known?.label ?? (row.label as string);
                      })
                      .filter(Boolean)}
                  />
                ),
              },
            ]}
            title="Access & preferences"
          />
          <BookingEvidenceSection
            bookingId={params.id}
            checkin={{
              arrivedAt: booking.arrived_at ?? null,
              overrideRequested: Boolean(booking.checkin_override_requested),
              verified: booking.checkin_verified ?? null,
            }}
            checkout={{
              actualEnd: booking.actual_end_time ?? null,
              overrideRequested: Boolean(booking.checkout_override_requested),
            }}
          />
          <DetailSection
            description="Everything else the customer gave us, plus how the booking was made."
            rows={[
              { label: "Booked", value: ukDateTime(booking.created_at) },
              {
                label: "How it was made",
                value: draftRow?.prepared_by
                  ? `Prepared by ${preparer?.full_name ?? "an admin"} ${ukDateTime(draftRow.prepared_at)}, confirmed by the customer`
                  : draftRow
                    ? `Online booking (started ${ukDateTime(draftRow.created_at)})`
                    : "Online booking",
              },
              { label: "Service group", value: humanize(booking.service_category) },
              { label: "Postcode", value: address?.postcode ?? null },
              { label: "Property type", value: humanize(address?.property_type) },
              {
                label: "Rooms shown",
                value: hasSnapshot
                  ? `As booked${Array.isArray(booking.booked_other_room_types) && booking.booked_other_room_types.length ? ` · other rooms: ${booking.booked_other_room_types.join(", ")}` : ""}`
                  : "From the address today (booked before rooms were saved per booking)",
              },
              { label: "Address label", value: address?.label ?? null },
              {
                label: "Map",
                value:
                  address?.latitude != null && address?.longitude != null ? (
                    <a
                      className="text-[#524096] hover:underline"
                      href={`https://www.google.com/maps?q=${address.latitude},${address.longitude}`}
                      rel="noreferrer"
                      target="_blank"
                    >
                      Open pin ({Number(address.latitude).toFixed(5)}, {Number(address.longitude).toFixed(5)})
                    </a>
                  ) : null,
              },
              {
                label: "Office spaces",
                value: Array.isArray(booking.commercial_spaces) && booking.commercial_spaces.length
                  ? (booking.commercial_spaces as OfficeSpaceDraft[])
                      .map((space) => `${space.quantity} × ${space.customLabel || humanize(space.spaceType)} (${humanize(space.size)})`)
                      .join("\n")
                  : null,
                wide: Boolean(booking.commercial_spaces?.length),
              },
              {
                label: "Preferred cleaner",
                value: preferredCleaner ? (
                  <Link className="text-[#524096] hover:underline" href={`/admin/cleaners/${preferredCleaner.id}`}>
                    {preferredCleaner.full_name ?? "Cleaner"}
                  </Link>
                ) : booking.prefer_same_cleaner ? "Same cleaner as before" : "No preference",
              },
              {
                label: "Promo code",
                value: promo?.code ?? null,
              },
              {
                label: "Offer",
                value: booking.offer_kind
                  ? humanize(booking.offer_kind)
                  : Number(booking.offer_free_hours ?? 0) > 0
                    ? `${booking.offer_free_hours}h free`
                    : null,
              },
              { label: "Discount", value: Number(booking.discount_pence ?? 0) > 0 ? poundsFromPence(Number(booking.discount_pence)) : null },
              { label: "Setup fee", value: Number(booking.setup_fee_pence ?? 0) > 0 ? poundsFromPence(Number(booking.setup_fee_pence)) : null },
              {
                label: "Came from an ad callback",
                value: redeemedCallback ? (
                  <Link className="text-[#524096] hover:underline" href={`/admin/callback-leads/${redeemedCallback.id}`}>
                    Yes ({redeemedCallback.source})
                  </Link>
                ) : "No",
              },
              {
                label: "Recommended standard",
                value: booking.recommended_cleaning_standard ? standardLabel(booking.recommended_cleaning_standard) : null,
              },
              {
                label: "Part of a series",
                value: booking.parent_booking_id ? (
                  <Link
                    className="text-[#524096] hover:underline"
                    href={`/admin/recurring/${booking.parent_booking_id}`}
                  >
                    View recurring plan
                  </Link>
                ) : booking.is_recurring ? (
                  <Link
                    className="text-[#524096] hover:underline"
                    href={`/admin/recurring/${booking.id}`}
                  >
                    View recurring plan
                  </Link>
                ) : (
                  "One-off"
                ),
              },
              {
                label: "Customer notes, exactly as written",
                value: notes || "None",
                wide: true,
              },
            ]}
            title="Booking record"
          />
        </div>
        <AdminExtraTime
          bookingId={params.id}
          bookingPence={Number(booking.amount_total ?? 0)}
          rows={(extraTime ?? []) as ExtraTimeRow[]}
        />
        {editPanel ? <BookingEditPanel {...editPanel} /> : null}
        <BookingEditHistory
          bookingId={params.id}
          entries={historyEntries}
          hasCleaner={Boolean(booking.cleaner_id)}
          undoableId={undoableId}
        />
        <BookingEmailLog entries={emailEntries} />
        <DuplicateBooking
          bookingId={params.id}
          customerName={booking.customer?.full_name ?? "the customer"}
        />
        {booking.status === "cancelled" ? (
          <ReinstateBooking
            bookingId={params.id}
            cancellationReason={booking.cancellation_reason ?? null}
            cleaners={cleanerOptions}
            isRecurring={Boolean(booking.is_recurring)}
            paymentFailed={Boolean(
              (booking as { payment_preauth_failed_at?: string | null }).payment_preauth_failed_at &&
                booking.payment_status === "unpaid",
            )}
            scheduledDate={booking.scheduled_date}
            scheduledStartTime={booking.scheduled_start_time}
          />
        ) : null}
        <BookingActions
          key={booking.status}
          allocatedCleaners={booking.allocated_cleaners ?? 1}
          bookingId={params.id}
          canOverrideStatus={canOverrideStatus}
          canWaiveFee={canRefundMoney}
          checkinOverrideRequested={Boolean(booking.checkin_override_requested)}
          checkoutOverrideRequested={Boolean(booking.checkout_override_requested)}
          cleaners={cleanerOptions}
          currentStatus={booking.status}
          statusOptions={statusOptions}
          teamMemberIds={(team ?? []).map((row) => row.cleaner_id)}
        />
        {[
          "pending_match",
          "matched",
          "confirmed",
          "cleaner_en_route",
          "no_show",
        ].includes(booking.status) ? (
          <>
            <MatchingControls
              bookingId={params.id}
              pausedAt={booking.matching_paused_at ?? null}
              radiusOverrideKm={
                booking.matching_radius_override_km != null
                  ? Number(booking.matching_radius_override_km)
                  : null
              }
            />
            <ReplaceCleanerPanel bookingId={params.id} />
          </>
        ) : null}
      </div>
      <CleanerPayPanel
        bookingId={params.id}
        canChange={canChangeCleanerPay}
        cleanerPence={Number(booking.amount_cleaner ?? 0)}
        extraTimePence={extraCleanerPayUnavailable ? 0 : extraCleanerPence}
        fixedPayments={fixedPayments}
        isRecurring={Boolean(booking.is_recurring)}
        locked={
          extraCleanerPayUnavailable
            ? "Cleaner pay details could not be loaded. Reload the booking to edit pay."
            : fixedPayments.length > 0
              ? "A fixed cleaner payment applies to this visit."
              : ["cancelled", "no_show"].includes(booking.status)
                ? "Restore the visit before changing cleaner pay."
                : ["released", "refunded"].includes(booking.payment_status) || (cleanerPayoutItems.count ?? 0) > 0
                  ? "Payment has already been captured or cleaner pay has entered a payout."
                  : null
        }
        paidHours={paidCleanerHours({
          allocatedCleaners: booking.allocated_cleaners,
          cleanerHours: booking.cleaner_hours,
          estimatedDurationHours: bookedHours,
        })}
        pay={cleanerPay}
        teamSize={Math.max(1, Number(booking.allocated_cleaners ?? 1) || 1)}
      />
      <PaymentConsole
        bookingId={params.id}
        canRefundMoney={canRefundMoney}
        extraTime={extraTimeError ? null : extraTime ?? []}
        extraCleanerPence={extraCleanerPayUnavailable || fixedPayments.length ? null : extraCleanerPence}
      />
      <section className="rounded-xl border bg-card p-4 sm:p-5">
        <h2 className="font-semibold">Invoices and statements</h2>
        {financialDocs?.length ? (
          <ul className="mt-3 divide-y text-sm">
            {financialDocs.map((doc) => (
              <li className="flex flex-wrap items-center justify-between gap-2 py-2" key={doc.id}>
                <span>
                  <span className="font-mono text-xs font-semibold">{doc.number}</span>{" "}
                  {DOC_TYPE_LABELS[doc.doc_type as keyof typeof DOC_TYPE_LABELS] ?? doc.doc_type}
                  {doc.cleaner_id ? ` · ${decisionNames[doc.cleaner_id] ?? "cleaner"}` : ""}
                  <span className="text-muted-foreground"> · {ukDateTime(doc.issued_at)}</span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="tabular-nums">{formatMoney(Number(doc.total_pence))}</span>
                  <a className="font-medium text-primary hover:underline" href={`/api/documents/${doc.id}?view=1`} rel="noreferrer" target="_blank">
                    PDF
                  </a>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            None yet. The invoice, commission invoice and settlement statement are issued when payment is taken; credit
            notes when money is refunded.
          </p>
        )}
      </section>
      <MatchingDecisionLog
        cleanerName={booking.cleaner?.full_name ?? null}
        customerName={booking.customer?.full_name ?? null}
        decisions={(matching ?? [])
          .filter(
            (item) =>
              !item.cleaner_id || audienceCleanerIds.has(item.cleaner_id),
          )
          .map((item) => ({
          cleaner_id: item.cleaner_id,
          created_at: item.created_at,
          decision: item.decision,
          reasons:
            item.reasons && typeof item.reasons === "object"
              ? (item.reasons as Record<string, unknown>)
              : null,
        }))}
        matchingList={reserves.map((item) => ({
          name: decisionNames[item.cleaner_id] ?? "Cleaner",
          rank: item.rank,
          status: item.status,
        }))}
        names={decisionNames}
        offerExpiresAt={openOffer?.expires_at ?? null}
        offerOpen={Boolean(openOffer)}
        status={booking.status}
      />
      <DetailSection
        description="The five independent status dimensions (ADM-04). Kept in step automatically; the legacy booking status remains authoritative until the lifecycle cutover."
        rows={[
          { label: "Lifecycle", value: humanize(booking.lifecycle_status) },
          { label: "Matching", value: humanize(booking.matching_status) },
          { label: "Attendance", value: humanize(booking.attendance_status) },
          { label: "Payment", value: humanize(booking.payment_state) },
          { label: "Payout", value: humanize(booking.payout_state) },
        ]}
        title="Status dimensions"
      />
      <PagedSimpleTable title="Status timeline" rows={(timeline ?? []).map((item) => [ukDateTime(item.created_at), `${item.from_status ?? "created"} → ${item.to_status}`, item.note ?? "-"])} />
      <PagedSimpleTable title="Messages thread" rows={(messages ?? []).map((item) => [ukDateTime(item.created_at), item.sender?.full_name ?? "Unknown", item.content])} />
    </div>
  );
}

async function loadCleanerNames(
  admin: ReturnType<typeof createAdminClient>,
  ids: string[],
) {
  const names: Record<string, string> = {};
  for (let offset = 0; offset < ids.length; offset += 80) {
    const { data } = await admin
      .from("profiles")
      .select("id,full_name")
      .in("id", ids.slice(offset, offset + 80));
    for (const cleaner of data ?? []) {
      if (cleaner.full_name) names[cleaner.id] = cleaner.full_name;
    }
  }
  return names;
}

function formatVisitHours(hours: number) {
  const total = Math.round(hours * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (m === 0) return `${h}h`;
  if (m === 30) return `${h}h30`;
  return `${h}h${String(m).padStart(2, "0")}`;
}

function propertyConditionLabel(value: string | null) {
  if (value === "maintained") return "Easy to get in and move around";
  if (value === "extra_attention") return "Please take extra care moving around";
  if (value === "neglected") return "The home needs a bigger first clean";
  return null;
}

function leftoverCustomerNotes(notes: string) {
  return notes
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter(
      (line) =>
        !/^no pets\.?$/i.test(line) &&
        !/^pets present/i.test(line) &&
        !/^also available at:/i.test(line) &&
        !/^custom calendar dates:/i.test(line),
    )
    .join("\n\n");
}

function alternateTimesFromNotes(notes: string) {
  const match = notes.match(/Also available at:\s*(.+)/i);
  if (!match) return [];
  return match[1]
    .split(/,\s*/)
    .map((slot) => slot.trim())
    .filter(Boolean);
}

