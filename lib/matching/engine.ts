import { addMinutes } from "date-fns";

import { parseTransportModes } from "@/lib/cleaner/onboarding-compliance";
import { bookingServiceName } from "@/lib/customer/services";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { getDistanceInMetres } from "@/lib/maps/distance";
import {
  routeTimeMinutes,
  routingModeFromTransport,
} from "@/lib/maps/route-time";
import { postcodeInArea } from "@/lib/matching/postcode";
import {
  loadMatchingTravelBufferMinutes,
  scheduleClash,
} from "@/lib/matching/schedule-conflict";
import { sameAudience } from "@/lib/matching/seed-accounts";
import { alertAdmins } from "@/lib/notifications/admin";
import { sendPushNotification } from "@/lib/notifications/send";
import { createAdminClient } from "@/lib/supabase/admin";

const tierRank = { bronze: 0, silver: 1, gold: 2, rose_gold: 3, elite: 3 };

// Specialist work needs an approved skills assessment when ops flagged the
// cleaner for specialist review. (deep_clean is silver-gated, so not listed.)
const SPECIALIST_SERVICE_TYPES = new Set([
  "end_of_tenancy",
  "move_in",
  "move_out",
  "hospital_discharge",
  "illness_recovery",
  "post_injury",
  "postpartum",
  "bereavement_support",
  "post_construction",
]);

// Booking add-ons where the cleaner brings the Mundoria product/equipment kit.
const SUPPLY_ADD_ON_IDS = ["cleaning_products", "cleaning_equipment"];

const LONG_TRAVEL_METRES = 8046; // 5 miles
const TRANSPORT_RANK_PENALTY = 5; // reliability points, soft only
const EQUIPMENT_RANK_PENALTY = 5; // reliability points, soft only

interface MatchingOptions {
  /** Evaluate and return candidates without writing offers or decisions. */
  dryRun?: boolean;
  excludeCleanerIds?: string[];
}

/** Live candidate list for the replace-cleaner panel (ADM-06.01). */
export async function listReplacementCandidates(
  bookingId: string,
  options: Omit<MatchingOptions, "dryRun"> = {},
) {
  const result = await runMatchingEngine(bookingId, { ...options, dryRun: true });
  const considered = result.considered ?? [];
  const eligible = considered
    .filter((row) => row.eligible)
    .sort(
      (left, right) =>
        Number(right.preferred) - Number(left.preferred) ||
        right.reliability -
          right.rankPenalty -
          (left.reliability - left.rankPenalty) ||
        tierRank[right.tier] - tierRank[left.tier] ||
        ((left as { routeMinutes?: number | null }).routeMinutes ??
          Number.POSITIVE_INFINITY) -
          ((right as { routeMinutes?: number | null }).routeMinutes ??
            Number.POSITIVE_INFINITY) ||
        left.distance - right.distance,
    )
    .map((row) => ({
      cleanerId: row.cleanerId,
      cleanerName: row.cleanerName,
      distanceMetres: Number.isFinite(row.distance)
        ? Math.round(row.distance)
        : null,
      preferred: row.preferred,
      reliability: row.reliability,
      score:
        (row.preferred ? 10_000 : 0) +
        tierRank[row.tier] * 1_000 -
        row.rankPenalty * 10 -
        (Number.isFinite(row.distance) ? row.distance / 100 : 10_000),
      tier: row.tier,
    }));
  const ineligible = considered
    .filter((row) => !row.eligible)
    .map((row) => ({
      cleanerId: row.cleanerId,
      cleanerName: row.cleanerName,
      distanceMetres: Number.isFinite(row.distance)
        ? Math.round(row.distance)
        : null,
      reasonLabels: skipReasonLabels(row.reasons),
      reasons: row.reasons,
      reliability: row.reliability,
      tier: row.tier,
    }));
  return { eligible, ineligible };
}

function skipReasonLabels(reasons: Record<string, unknown>): string[] {
  const labels: string[] = [];
  if (reasons.excluded) labels.push("Excluded from this rematch");
  if (reasons.blocked) labels.push("Blocked for this customer");
  if (reasons.absent) labels.push("On absence");
  if (reasons.conflict) {
    labels.push(
      reasons.conflict_kind === "buffer"
        ? "Too little travel time between jobs"
        : "Already booked at this time",
    );
  }
  if (reasons.slot_available === false) labels.push("Outside availability");
  if (reasons.tier_ok === false) labels.push("Tier too low for this service");
  if (reasons.reliability_ok === false) labels.push("Reliability too low");
  if (reasons.insurance_expired) labels.push("Insurance expired");
  if (reasons.right_to_work_ended) labels.push("Right to work ended");
  if (reasons.specialist_blocked) labels.push("Specialist skills not approved");
  if (reasons.in_radius === false && reasons.postcode_match === false) {
    labels.push("Outside working area");
  }
  if (reasons.equipment_gap) labels.push("May need Mundoria supplies");
  if (reasons.transport_penalty) labels.push("Long trip on walk/bike only");
  return labels.length ? labels : ["Not eligible"];
}

export async function runMatchingEngine(
  bookingId: string,
  options: MatchingOptions = {},
) {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "*,address:addresses(*),customer:profiles!bookings_customer_id_fkey(email,full_name,notification_preferences)",
    )
    .eq("id", bookingId)
    .single();
  if (!booking?.address) throw new Error("Booking or address not found.");

  // Paused searches receive no automatic offers (ADM-06.02). Dry-run
  // candidate lists still evaluate so ops can pick by hand.
  if (booking.matching_paused_at && !options.dryRun) {
    return { considered: [], matched: false as const, paused: true as const };
  }

  const day = new Date(`${booking.scheduled_date}T12:00:00`).getDay();
  const [
    { data: candidates },
    { data: existingBookings },
    { data: absences },
    { data: supplyAddOns },
    { data: favouriteRows },
    { data: blockedRows },
    travelBufferMinutes,
  ] = await Promise.all([
    admin
      .from("profiles")
      .select(
        "id,email,full_name,notification_preferences,onesignal_player_id,cleaner_profiles!cleaner_profiles_id_fkey!inner(tier,status,dbs_verified,insurance_status,insurance_expiry_date,right_to_work_status,right_to_work_expires_on,working_radius_km,location_tracking_consent_at,cancellation_count,cleaner_fault_cancel_count,specialist_review_required,skills_assessment_status,transport_mode,equipment_ownership,equipment_transport),cleaner_services!inner(service_type,is_active),cleaner_availability!inner(day_of_week,start_time,end_time,is_available),cleaner_working_areas(postcode_prefix,latitude,longitude)",
      )
      .eq("role", "cleaner")
      .in("cleaner_profiles.status", ["certified", "active"])
      .eq("cleaner_profiles.dbs_verified", true)
      .eq("cleaner_services.service_type", booking.service_type)
      .eq("cleaner_services.is_active", true)
      .eq("cleaner_availability.day_of_week", day)
      .eq("cleaner_availability.is_available", true),
    admin
      .from("bookings")
      .select(
        "cleaner_id,scheduled_date,scheduled_start_time,estimated_duration_hours",
      )
      .eq("scheduled_date", booking.scheduled_date)
      .not("cleaner_id", "is", null)
      .not("status", "in", '("cancelled","no_show")'),
    admin
      .from("cleaner_absences")
      .select("cleaner_id")
      .lte("starts_on", booking.scheduled_date)
      .gte("ends_on", booking.scheduled_date),
    admin
      .from("booking_add_ons")
      .select("add_on_id")
      .eq("booking_id", bookingId)
      .in("add_on_id", SUPPLY_ADD_ON_IDS),
    admin
      .from("favourite_cleaners")
      .select("cleaner_id")
      .eq("customer_id", booking.customer_id),
    admin
      .from("blocked_pairs")
      .select("cleaner_id")
      .eq("customer_id", booking.customer_id),
    loadMatchingTravelBufferMinutes(admin),
  ]);
  const needsSupply = (supplyAddOns ?? []).length > 0;
  const specialistService = SPECIALIST_SERVICE_TYPES.has(booking.service_type);
  const favouriteIds = new Set(
    (favouriteRows ?? []).map((row) => row.cleaner_id as string),
  );
  const blockedIds = new Set(
    (blockedRows ?? []).map((row) => row.cleaner_id as string),
  );
  // Documented radius rule (ADM-06.02): platform soft cap 25 mi; cleaner
  // working radius; optional per-booking override (management for >25 mi).
  const PLATFORM_CAP_METRES = 25 * 1609.344;
  const overrideKm =
    booking.matching_radius_override_km != null
      ? Number(booking.matching_radius_override_km)
      : null;
  const absentCleaners = new Set(
    (absences ?? []).map((absence) => absence.cleaner_id as string),
  );

  const bookingStart = new Date(
    `${booking.scheduled_date}T${booking.scheduled_start_time}`,
  );
  const bookingEnd = addMinutes(
    bookingStart,
    Number(booking.estimated_duration_hours ?? 2) * 60,
  );
  const excluded = new Set(options.excludeCleanerIds ?? []);
  const bookingCustomer = Array.isArray(booking.customer)
    ? booking.customer[0]
    : booking.customer;
  // Seed/test cleaners never see real bookings (and real cleaners never see
  // seed bookings). They are dropped before scoring, so they can't become the
  // primary, a reserve, or a team invite.
  const audienceCandidates = (candidates ?? []).filter((candidate) =>
    sameAudience(
      bookingCustomer?.email as string | null | undefined,
      candidate.email as string | null,
    ),
  );
  const considered = audienceCandidates.flatMap((candidate) => {
    const cleanerProfile = Array.isArray(candidate.cleaner_profiles)
      ? candidate.cleaner_profiles[0]
      : candidate.cleaner_profiles;
    const availability = Array.isArray(candidate.cleaner_availability)
      ? candidate.cleaner_availability
      : [candidate.cleaner_availability];
    const areas = candidate.cleaner_working_areas ?? [];
    const slotAvailable = availability.some(
      (slot) => {
        const slotStart = new Date(
          `${booking.scheduled_date}T${slot.start_time}`,
        );
        const slotEnd = new Date(
          `${booking.scheduled_date}T${slot.end_time}`,
        );
        return bookingStart >= slotStart && bookingEnd <= slotEnd;
      },
    );
    let conflictKind: "buffer" | "overlap" | null = null;
    let conflictGapMinutes: number | null = null;
    for (const existing of existingBookings ?? []) {
      if (existing.cleaner_id !== candidate.id) continue;
      const start = new Date(
        `${existing.scheduled_date}T${existing.scheduled_start_time}`,
      );
      const end = addMinutes(
        start,
        Number(existing.estimated_duration_hours ?? 2) * 60,
      );
      const clash = scheduleClash(
        { end: bookingEnd, start: bookingStart },
        { end, start },
        travelBufferMinutes,
      );
      if (!clash) continue;
      conflictKind = clash.kind;
      conflictGapMinutes =
        clash.kind === "buffer" ? clash.minutesApart : null;
      break;
    }
    const conflict = conflictKind != null;
    const postcodeMatch = areas.some((area) =>
      postcodeInArea(booking.address.postcode, area.postcode_prefix),
    );
    let distance = Infinity;
    let originLat: number | null = null;
    let originLon: number | null = null;
    if (
      booking.address.latitude != null &&
      booking.address.longitude != null
    ) {
      for (const area of areas) {
        if (area.latitude == null || area.longitude == null) continue;
        const metres = getDistanceInMetres(
          Number(area.latitude),
          Number(area.longitude),
          Number(booking.address.latitude),
          Number(booking.address.longitude),
        );
        if (metres < distance) {
          distance = metres;
          originLat = Number(area.latitude);
          originLon = Number(area.longitude);
        }
      }
    }
    const distances = Number.isFinite(distance) ? [distance] : [];
    const cleanerRadiusMetres =
      Number(cleanerProfile.working_radius_km ?? 24.14) * 1000;
    const radiusLimit =
      overrideKm != null && Number.isFinite(overrideKm)
        ? overrideKm * 1000
        : Math.min(cleanerRadiusMetres, PLATFORM_CAP_METRES);
    const inRadius = Number.isFinite(distance) && distance <= radiusLimit;
    const tierOk =
      tierRank[cleanerProfile.tier as keyof typeof tierRank] >=
      tierRank[
        (
          {
            airbnb_turnover: "silver",
            bereavement_support: "silver",
            communal_area: "silver",
            deep_clean: "silver",
            educational_facility: "silver",
            end_of_tenancy: "gold",
            holiday_let: "silver",
            hospital_discharge: "gold",
            illness_recovery: "gold",
            move_in: "gold",
            move_out: "gold",
            post_construction: "gold",
            post_injury: "gold",
            postpartum: "gold",
            pregnancy_support: "silver",
            same_day: "silver",
            serviced_accommodation: "silver",
          } as Record<string, keyof typeof tierRank>
        )[booking.service_type] ?? "bronze"
      ];
    const consentOk = Boolean(cleanerProfile.location_tracking_consent_at);
    const insuranceExpiry = cleanerProfile.insurance_expiry_date as
      | string
      | null;
    const insuranceExpired =
      cleanerProfile.insurance_status === "expired" ||
      Boolean(
        insuranceExpiry && insuranceExpiry < new Date().toISOString().slice(0, 10),
      );
    // Permission to work in the UK must not have ended.
    const rtwExpiry = cleanerProfile.right_to_work_expires_on as string | null;
    const rightToWorkEnded =
      cleanerProfile.right_to_work_status === "expired" ||
      Boolean(rtwExpiry && rtwExpiry < new Date().toISOString().slice(0, 10));
    // ADM-10.01: prefer cleaner-attributed cancels; fall back to the live counter.
    const reliability = Math.max(
      0,
      100 -
        Number(
          cleanerProfile.cleaner_fault_cancel_count ??
            cleanerProfile.cancellation_count ??
            0,
        ) *
          10,
    );
    const isPreferred =
      booking.preferred_cleaner_id === candidate.id ||
      favouriteIds.has(candidate.id);
    const reliabilityOk = reliability >= 40 || isPreferred;
    const blocked = blockedIds.has(candidate.id);
    const specialistBlocked =
      specialistService &&
      cleanerProfile.specialist_review_required === true &&
      cleanerProfile.skills_assessment_status !== "approved";
    const travelModes = parseTransportModes(
      (cleanerProfile.transport_mode as string | null) ?? "",
    ).modes;
    const hasFasterTransport = travelModes.some(
      (mode) => mode === "car" || mode === "public" || mode === "other",
    );
    const slowTransportOnly =
      travelModes.length > 0 &&
      !hasFasterTransport &&
      travelModes.every((mode) => mode === "walk" || mode === "bike");
    const slowTransportLongTrip =
      slowTransportOnly &&
      Number.isFinite(distance) &&
      distance > LONG_TRAVEL_METRES;
    const equipmentGap =
      needsSupply &&
      (cleanerProfile.equipment_ownership === "none" ||
        cleanerProfile.equipment_transport === "prefer_provided");
    const rankPenalty =
      (slowTransportLongTrip ? TRANSPORT_RANK_PENALTY : 0) +
      (equipmentGap ? EQUIPMENT_RANK_PENALTY : 0);
    const eligible =
      !blocked &&
      !specialistBlocked &&
      !excluded.has(candidate.id) &&
      !absentCleaners.has(candidate.id) &&
      !insuranceExpired &&
      !rightToWorkEnded &&
      slotAvailable &&
      !conflict &&
      tierOk &&
      reliabilityOk &&
      (distances.length ? inRadius : postcodeMatch);
    return [
      {
        cleanerId: candidate.id,
        cleanerName: candidate.full_name as string | null,
        distance,
        email: candidate.email as string | null,
        emailPreference: (
          candidate.notification_preferences as { email?: boolean } | null
        )?.email,
        eligible,
        originLat,
        originLon,
        playerId: candidate.onesignal_player_id as string | null,
        preferred: isPreferred,
        rankPenalty,
        reliability,
        routeMinutes: null as number | null,
        travelModes,
        reasons: {
          absent: absentCleaners.has(candidate.id),
          blocked,
          conflict,
          conflict_gap_minutes: conflictGapMinutes,
          conflict_kind: conflictKind,
          distance_metres: Number.isFinite(distance) ? Math.round(distance) : null,
          excluded: excluded.has(candidate.id),
          favourite: favouriteIds.has(candidate.id),
          in_radius: inRadius,
          equipment_gap: equipmentGap,
          insurance_expired: insuranceExpired,
          maps_failed: false,
          right_to_work_ended: rightToWorkEnded,
          postcode_match: postcodeMatch,
          reliability_ok: reliabilityOk,
          route_minutes: null as number | null,
          route_source: null as "haversine_fallback" | "route" | null,
          slot_available: slotAvailable,
          specialist_blocked: specialistBlocked,
          transport_penalty: slowTransportLongTrip,
          travel_buffer_minutes: travelBufferMinutes,
          tier_ok: tierOk,
          location_consent: consentOk,
        },
        tier: cleanerProfile.tier as keyof typeof tierRank,
      },
    ];
  });

  const consideredOnce = await enrichShortlistRouteTimes(
    dedupeCandidates(considered),
    booking.address.latitude != null
      ? Number(booking.address.latitude)
      : null,
    booking.address.longitude != null
      ? Number(booking.address.longitude)
      : null,
  );
  const ranked = consideredOnce
    .filter((candidate) => candidate.eligible)
    .sort(
      (left, right) =>
        Number(right.preferred) - Number(left.preferred) ||
        right.reliability -
          right.rankPenalty -
          (left.reliability - left.rankPenalty) ||
        tierRank[right.tier] - tierRank[left.tier] ||
        (left.routeMinutes ?? Number.POSITIVE_INFINITY) -
          (right.routeMinutes ?? Number.POSITIVE_INFINITY) ||
        left.distance - right.distance,
    );
  const winner = ranked[0];

  if (options.dryRun) {
    return {
      considered: consideredOnce,
      matched: false as const,
    };
  }

  await admin.from("matching_decisions").insert(
    consideredOnce.map((candidate) => ({
      booking_id: bookingId,
      cleaner_id: candidate.cleanerId,
      decision:
        candidate.cleanerId === winner?.cleanerId
          ? "selected"
          : candidate.eligible
            ? "ranked_below_selected"
            : "ineligible",
      reasons: candidate.reasons,
      score:
        (candidate.preferred ? 10_000 : 0) +
        tierRank[candidate.tier] * 1_000 -
        candidate.rankPenalty * 10 -
        (Number.isFinite(candidate.distance) ? candidate.distance / 100 : 10_000),
    })),
  );

  if (!winner) {
    await admin
      .from("bookings")
      .update({
        cleaner_id: null,
        status: booking.status === "no_show" ? "no_show" : "pending_match",
      })
      .eq("id", bookingId);
    await alertAdmins(
      "matching_failed",
      "We could not find a cleaner for a booking",
      `Nobody was available for this ${bookingServiceName(booking)} visit. Please assign someone by hand.`,
      {
        booking_id: bookingId,
        bookingUrl: `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/admin/matching`,
        postcode: booking.address.postcode,
        scheduledDate: booking.scheduled_date,
        scheduledTime: booking.scheduled_start_time,
        serviceName: bookingServiceName(booking),
      },
    );
    return { considered, matched: false as const };
  }

  const previousCleanerId =
    (booking.cleaner_id as string | null) ??
    (booking.previous_cleaner_id as string | null);
  const { data: assigned } = await admin
    .from("bookings")
    .update({
      cleaner_id: winner.cleanerId,
      previous_cleaner_id: previousCleanerId,
      status: "matched",
    })
    .eq("id", bookingId)
    .in("status", ["pending_match", "no_show", "matched"])
    .select("id")
    .maybeSingle();
  if (!assigned) return { considered, matched: false as const };

  const { formEmergencyList } = await import("@/lib/matching/emergency-list");
  await formEmergencyList(
    bookingId,
    winner.cleanerId,
    ranked.map((candidate) => candidate.cleanerId),
  );

  if (Number(booking.allocated_cleaners ?? 1) > 1) {
    const { offerTeamSlots } = await import("@/lib/matching/team");
    const allocated = Number(booking.allocated_cleaners);
    const share = Math.floor(Number(booking.amount_cleaner ?? 0) / allocated);
    await offerTeamSlots({
      allocatedCleaners: allocated,
      bookingId,
      primaryCleanerId: winner.cleanerId,
      rankedCleanerIds: ranked.map((candidate) => candidate.cleanerId),
      sharePence: share,
    });
  }

  if (booking.prefer_same_cleaner) {
    await admin
      .from("bookings")
      .update({ preferred_cleaner_id: winner.cleanerId })
      .eq("parent_booking_id", bookingId)
      .neq("status", "cancelled");
  }

  const respondBy = addMinutes(new Date(), 30);

  await admin.from("cleaner_job_responses").upsert(
    {
      booking_id: bookingId,
      cleaner_id: winner.cleanerId,
      expires_at: respondBy.toISOString(),
      offered_at: new Date().toISOString(),
      responded_at: null,
      response: "expired",
    },
    { onConflict: "booking_id,cleaner_id" },
  );

  await Promise.all([
    sendPushNotification(
      winner.cleanerId,
      "New cleaning job",
      `A ${bookingServiceName(booking).toLowerCase()} job is waiting for you.`,
      { booking_id: bookingId },
    ),
    // The customer already has "request received" from checkout and hears
    // again when a cleaner accepts. Matching can run many times, so it only
    // speaks up when a cleaner dropped out.
    previousCleanerId
      ? sendPushNotification(
          booking.customer_id,
          "We’re arranging a new cleaner",
          "Your previous cleaner couldn’t take this job. We’re finding another Mundoria professional for you.",
          { booking_id: bookingId },
        )
      : null,
    sendCleanerJobOfferEmail(),
  ]);
  return { cleanerId: winner.cleanerId, considered, matched: true as const };

  async function sendCleanerJobOfferEmail() {
    if (winner.emailPreference === false || !winner.email) return false;
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
    return sendBrandedEmail({
      data: {
        address: boroughOnly(booking.address.city, booking.address.postcode),
        appUrl,
        bookingId,
        jobUrl: `${appUrl}/cleaner/job/${bookingId}`,
        respondBy: respondBy.toLocaleString("en-GB"),
        scheduledDate: booking.scheduled_date,
        scheduledTime: booking.scheduled_start_time?.slice(0, 5),
        serviceName: bookingServiceName(booking),
      },
      template: "cleaner.job_offer",
      to: winner.email,
    });
  }
}

type RouteEnrichable = {
  cleanerId: string;
  distance: number;
  eligible: boolean;
  originLat: number | null;
  originLon: number | null;
  reasons: Record<string, unknown>;
  routeMinutes: number | null;
  travelModes: string[];
};

/** Route minutes for the eligible shortlist; haversine stays if maps fail. */
async function enrichShortlistRouteTimes<T extends RouteEnrichable>(
  candidates: T[],
  bookingLat: number | null,
  bookingLon: number | null,
) {
  if (bookingLat == null || bookingLon == null) return candidates;

  const shortlist = candidates.filter(
    (row) =>
      row.eligible &&
      row.originLat != null &&
      row.originLon != null &&
      Number.isFinite(row.distance),
  );
  if (!shortlist.length) return candidates;

  const byId = new Map(candidates.map((row) => [row.cleanerId, row]));
  await Promise.all(
    shortlist.map(async (row) => {
      const result = await routeTimeMinutes({
        fromLat: row.originLat as number,
        fromLon: row.originLon as number,
        mode: routingModeFromTransport(row.travelModes),
        toLat: bookingLat,
        toLon: bookingLon,
      });
      const target = byId.get(row.cleanerId);
      if (!target) return;
      target.routeMinutes = result.routeMinutes;
      if (result.source === "route" && Number.isFinite(result.distanceMetres)) {
        target.distance = result.distanceMetres;
      }
      target.reasons = {
        ...target.reasons,
        distance_metres: Number.isFinite(target.distance)
          ? Math.round(target.distance)
          : target.reasons.distance_metres,
        maps_failed: result.mapsFailed,
        route_minutes: result.routeMinutes,
        route_source: result.source,
      };
    }),
  );
  return Array.from(byId.values());
}

function dedupeCandidates<T extends { cleanerId: string; distance: number; eligible: boolean }>(
  candidates: T[],
) {
  const byCleaner = new Map<string, T>();
  for (const candidate of candidates) {
    const current = byCleaner.get(candidate.cleanerId);
    if (!current) {
      byCleaner.set(candidate.cleanerId, candidate);
      continue;
    }
    if (candidate.eligible !== current.eligible) {
      if (candidate.eligible) byCleaner.set(candidate.cleanerId, candidate);
      continue;
    }
    if (candidate.distance < current.distance) {
      byCleaner.set(candidate.cleanerId, candidate);
    }
  }
  return Array.from(byCleaner.values());
}

function boroughOnly(city?: string | null, postcode?: string | null) {
  return [city, postcode?.split(/\s+/)[0]].filter(Boolean).join(", ");
}
