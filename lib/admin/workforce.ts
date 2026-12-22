import { cleanerApprovalBlockers } from "@/lib/admin/cleaner-approval";
import { PIPELINE_STAGE_LABELS, cleanerPipelineStage } from "@/lib/admin/cleaner-pipeline";
import {
  BIRMINGHAM_CENTRE,
  RECRUITMENT_RADIUS_MILES,
  WORKFORCE_PLACES,
} from "@/lib/admin/workforce-places";
import { parseTransportModes } from "@/lib/cleaner/onboarding-compliance";
import { isSeedEmail } from "@/lib/matching/seed-accounts";
import { createAdminClient } from "@/lib/supabase/admin";

import { CONTACT_OUTCOMES, WORKFORCE_GROUPS, type ContactOutcome, type WorkforceGroup } from "./workforce-shared";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

/**
 * Live workforce report: who we have, where they are, what they can do, and
 * where the gaps are. Built from platform data on every page load.
 */

type Admin = ReturnType<typeof createAdminClient>;
type Row = Record<string, unknown>;

export { CONTACT_OUTCOMES, WORKFORCE_GROUPS, type ContactOutcome, type WorkforceGroup };

const SERVICE_LABELS: Record<string, string> = {
  airbnb_turnover: "Airbnb / short-let",
  bereavement_support: "Bereavement support",
  communal_area: "Communal areas",
  deep_clean: "Deep clean",
  educational_facility: "Schools / education",
  end_of_tenancy: "End of tenancy",
  hospital_discharge: "Hospital discharge",
  illness_recovery: "Illness recovery",
  move_in: "Move-in",
  office: "Office",
  one_off: "One-off",
  pregnancy_support: "Pregnancy support",
  regular: "Regular",
  retail_hospitality: "Retail / hospitality",
  serviced_accommodation: "Serviced accommodation",
};
const SPECIALIST = new Set([
  "deep_clean",
  "end_of_tenancy",
  "move_in",
  "bereavement_support",
  "pregnancy_support",
  "hospital_discharge",
  "illness_recovery",
]);
const HOURS_BANDS: Record<string, { estimate: number | null; label: string; type: "Full-time" | "Part-time" | "Flexible" }> = {
  "10_20": { estimate: 15, label: "10–20 h", type: "Part-time" },
  "20_30": { estimate: 25, label: "20–30 h", type: "Part-time" },
  "30_plus": { estimate: 32, label: "30+ h", type: "Full-time" },
  flexible: { estimate: null, label: "Flexible", type: "Flexible" },
};
const STEP_LABELS: Record<string, string> = {
  about: "About you (step 1)",
  agreements: "Final agreements (step 13)",
  appointment: "Meet the team (step 2)",
  consent: "Location consent (step 11)",
  coverage: "Where they work (step 4)",
  dbs: "DBS (step 9)",
  emergency: "Emergency contact (step 12)",
  identity: "ID & right to work (step 7)",
  ni: "Tax reference (step 8)",
  photo: "Profile photo (step 6)",
  quiz: "Getting-started guide (step 10)",
  ready: "Checklist (step 5)",
  work: "Work preferences (step 3)",
};
const STEP_ORDER = Object.keys(STEP_LABELS);
const PLATFORM_CAP_MILES = 25;
const DAY = 86_400_000;

export function milesBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

export type WorkforceCleaner = {
  areas: string[];
  autoReminders: number;
  availabilityDays: string | null;
  bookingPreferences: string[];
  canCarryKit: "Yes" | "No" | null;
  contacts: Array<{ at: string; by: string; note: string | null; outcome: ContactOutcome }>;
  daysSinceLogin: number | null;
  daysSinceSignup: number;
  email: string;
  equipmentTypes: string[];
  estHours: number | null;
  evenings: boolean | null;
  excluded: boolean;
  experienceLevel: string | null;
  furthestStep: string;
  group: WorkforceGroup;
  hoursBand: string | null;
  hoursType: string | null;
  id: string;
  inactive: boolean;
  kit: "Both" | "Equipment only" | "Products only" | "Neither" | null;
  lastLogin: string | null;
  locationSource: "Submitted application" | "Unfinished application" | null;
  milesFromBirmingham: number | null;
  mornings: boolean | null;
  afternoons: boolean | null;
  /** Approved, with availability and working areas set: can actually be matched. */
  available: boolean;
  name: string;
  regularWork: boolean | null;
  needsTraining: boolean | null;
  outstanding: string[];
  ownEquipment: string | null;
  ownProducts: string | null;
  payoutsReady: boolean;
  phone: string | null;
  points: Array<{ code: string; lat: number; lng: number }>;
  priorWork: string | null;
  radiusMiles: number | null;
  recommendedAction: string;
  services: string[];
  shortNotice: boolean | null;
  specialistReady: boolean | null;
  stage: string;
  stepRank: number;
  town: string | null;
  transport: string | null;
  weekdays: boolean | null;
  weekends: boolean | null;
  yearsExperience: number | null;
};

export type WorkforcePlaceCoverage = {
  approved: string[];
  bookings: number;
  coverage: "Strong" | "Limited" | "None";
  districts: string[];
  lat: number;
  lng: number;
  limitations: string[];
  miles: number;
  name: string;
  pipeline: number;
  recommendation: string;
  unfinishedNearby: number;
  waiting: number;
};

export type WorkforceBookingPoint = {
  lat: number;
  lng: number;
  /** Past booking that never got a cleaner. */
  missed: boolean;
  postcode: string;
  upcoming: boolean;
  /** Upcoming booking still waiting for a cleaner. */
  waiting: boolean;
};

export type ReadinessVerdict = { detail: string; status: "good" | "warn" | "bad"; title: string };

export type WorkforceReadiness = {
  backup: ReadinessVerdict & { thinPlaces: Array<{ approved: number; bookings: number; name: string }> };
  campaign: ReadinessVerdict & { focus: string[]; profile: string[] };
  demand: ReadinessVerdict & {
    availableCleaners: number;
    bookedHoursPerWeek: number;
    missedLast90: number;
    supplyHoursPerWeek: number;
    supplyAssumed: number;
    upcomingHoursPerWeek: number;
    waitingUpcoming: number;
  };
  limited: Array<{ lacks: string[]; name: string }>;
  recruit: Array<{ coverage: WorkforcePlaceCoverage["coverage"]; miles: number; name: string; reason: string; score: number }>;
  services: Array<{ approved: number; bookings: number; label: string; pipeline: number; status: "OK" | "Thin" | "At risk" | "No cleaner" }>;
};

export type WorkforceReport = {
  bookings: WorkforceBookingPoint[];
  cleaners: WorkforceCleaner[];
  generatedAt: string;
  places: WorkforcePlaceCoverage[];
  readiness: WorkforceReadiness;
};

function one<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

function listedOrWithin(cleaner: WorkforceCleaner, place: { districts: string[]; lat: number; lng: number }) {
  if (cleaner.areas.some((area) => place.districts.includes(area))) return true;
  const radius = Math.min(cleaner.radiusMiles ?? 0, PLATFORM_CAP_MILES);
  return radius > 0 && cleaner.points.some((point) => milesBetween(point, place) <= radius);
}

async function storageFolders(admin: Admin, bucket: string) {
  const folders = new Set<string>();
  for (let offset = 0; offset < 20_000; offset += 100) {
    const { data, error } = await admin.storage.from(bucket).list("", { limit: 100, offset });
    if (error || !data) break;
    for (const entry of data) if (!entry.id) folders.add(entry.name);
    if (data.length < 100) break;
  }
  return folders;
}

async function lastSignIns(admin: Admin, ids: Set<string>) {
  const result = new Map<string, string | null>();
  for (let page = 1; page < 50; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data) break;
    for (const user of data.users) if (ids.has(user.id)) result.set(user.id, user.last_sign_in_at ?? null);
    if (data.users.length < 1000) break;
  }
  return result;
}

export async function loadWorkforceReport(now = new Date()): Promise<WorkforceReport> {
  const admin = createAdminClient();
  const ninetyDaysAgo = new Date(now.getTime() - 90 * DAY).toISOString().slice(0, 10);
  const today = now.toISOString().slice(0, 10);

  const [{ data: profiles }, services, availability, areas, exams, reminders, progress, contacts, bookings, docFolders, photoFolders] =
    await Promise.all([
      fetchAllRows((from, to) =>
        admin
          .from("profiles")
          .select("id,full_name,email,phone,created_at,closed_at,deactivated_at,restricted_at,cleaner_profiles!cleaner_profiles_id_fkey(*)")
          .eq("role", "cleaner")
          .order("created_at", { ascending: false })
          .range(from, to),
      ),
      fetchAllRows((from, to) => admin.from("cleaner_services").select("cleaner_id,service_type").eq("is_active", true).order("id").range(from, to)),
      fetchAllRows((from, to) =>
        admin.from("cleaner_availability").select("cleaner_id,day_of_week,start_time,end_time").eq("is_available", true).order("id").range(from, to),
      ),
      fetchAllRows((from, to) =>
        admin.from("cleaner_working_areas").select("cleaner_id,postcode_prefix,latitude,longitude").order("id").range(from, to),
      ),
      fetchAllRows((from, to) => admin.from("skills_exam_attempts").select("cleaner_id,passed").order("id").range(from, to)),
      fetchAllRows((from, to) =>
        admin
          .from("lifecycle_email_deliveries")
          .select("event_key")
          .eq("status", "sent")
          .like("event_key", "lifecycle:cleaner.%")
          .order("event_key")
          .range(from, to),
      ),
      fetchAllRows((from, to) =>
        admin
          .from("cleaner_application_progress")
          .select("cleaner_id,furthest_step,answers,home_postcode_prefix,home_latitude,home_longitude")
          .order("cleaner_id")
          .range(from, to),
      ),
      fetchAllRows((from, to) =>
        admin
          .from("cleaner_contact_log")
          .select("cleaner_id,outcome,note,created_at,author:profiles!cleaner_contact_log_created_by_fkey(full_name)")
          .order("created_at", { ascending: false })
          .range(from, to),
      ),
      fetchAllRows((from, to) =>
        admin
          .from("bookings")
          .select("status,scheduled_date,service_type,estimated_duration_hours,address:addresses(postcode,latitude,longitude)")
          .gte("scheduled_date", ninetyDaysAgo)
          .neq("status", "cancelled")
          .order("id")
          .range(from, to),
      ),
      storageFolders(admin, "cleaner-documents"),
      storageFolders(admin, "avatars"),
    ]);

  const ids = new Set((profiles ?? []).map((row) => row.id as string));
  const signIns = await lastSignIns(admin, ids).catch(() => new Map<string, string | null>());

  const by = <T extends Row>(rows: T[] | null | undefined, key = "cleaner_id") => {
    const map = new Map<string, T[]>();
    for (const row of rows ?? []) {
      const id = row[key] as string;
      map.set(id, [...(map.get(id) ?? []), row]);
    }
    return map;
  };
  const servicesBy = by(services.data);
  const availabilityBy = by(availability.data);
  const areasBy = by(areas.data);
  const examsBy = by(exams.data);
  const progressBy = by(progress.data);
  const contactsBy = by(contacts.data);
  const remindersBy = new Map<string, number>();
  for (const row of reminders.data ?? []) {
    const id = String(row.event_key).split(":")[2];
    if (id) remindersBy.set(id, (remindersBy.get(id) ?? 0) + 1);
  }

  const cleaners: WorkforceCleaner[] = (profiles ?? []).map((profile) => {
    const id = profile.id as string;
    const cleaner = (one(profile.cleaner_profiles as Row | Row[]) ?? {}) as Row;
    const email = String(profile.email ?? "");
    const submitted = cleaner.onboarding_complete === true;
    const status = String(cleaner.status ?? "pending");
    const approved =
      (status === "certified" || status === "active") && !profile.closed_at && !profile.deactivated_at && !profile.restricted_at;
    const group: WorkforceGroup = approved
      ? "Approved and ready"
      : submitted
        ? "Submitted, checks in progress"
        : "Application not submitted";
    const prog = one(progressBy.get(id)) as Row | null;
    const answers = (prog?.answers ?? {}) as Row;
    const fromProgress = !submitted && prog;

    // Where they are: submitted areas, else what the unfinished application says.
    const areaRows = areasBy.get(id) ?? [];
    let points = areaRows.flatMap((row) =>
      row.latitude != null && row.longitude != null
        ? [{ code: String(row.postcode_prefix), lat: Number(row.latitude), lng: Number(row.longitude) }]
        : [],
    );
    let areaCodes = areaRows.map((row) => String(row.postcode_prefix).toUpperCase());
    let locationSource: WorkforceCleaner["locationSource"] = areaCodes.length ? "Submitted application" : null;
    if (!areaCodes.length && prog?.home_postcode_prefix) {
      areaCodes = [String(prog.home_postcode_prefix)];
      points =
        prog.home_latitude != null
          ? [{ code: String(prog.home_postcode_prefix), lat: Number(prog.home_latitude), lng: Number(prog.home_longitude) }]
          : [];
      locationSource = "Unfinished application";
    }
    const centre = points.length
      ? { lat: points.reduce((sum, p) => sum + p.lat, 0) / points.length, lng: points.reduce((sum, p) => sum + p.lng, 0) / points.length }
      : null;

    const pick = <T,>(submittedValue: T, progressKey: string): T | null => {
      if (submitted) return submittedValue;
      if (fromProgress && answers[progressKey] != null && answers[progressKey] !== "") return answers[progressKey] as T;
      return null;
    };
    const radiusMiles = submitted
      ? Math.round((Number(cleaner.working_radius_km ?? 16) / 1.609344) * 10) / 10
      : typeof answers.working_radius_miles === "number"
        ? answers.working_radius_miles
        : null;
    const transportRaw = pick(String(cleaner.transport_mode ?? ""), "transport_mode");
    const modes = transportRaw ? parseTransportModes(transportRaw).modes : [];
    const transport = transportRaw == null || !modes.length
      ? null
      : modes.includes("car")
        ? modes.includes("public") ? "Drives (own car) + public transport" : "Drives (own car)"
        : modes.includes("licence_no_car")
          ? "Drives but no car"
          : modes.includes("public")
            ? "Public transport"
            : modes.includes("bike") || modes.includes("walk")
              ? "Walks / cycles"
              : "Other";
    const equipment = pick(cleaner.equipment_ownership as string | null, "equipment_ownership");
    const products = pick(cleaner.products_ownership as string | null, "products_ownership");
    const owns = (value: string | null | undefined) => value === "yes" || value === "some";
    const kit = equipment == null && products == null
      ? null
      : owns(equipment) && owns(products)
        ? "Both"
        : owns(equipment)
          ? "Equipment only"
          : owns(products)
            ? "Products only"
            : "Neither";
    const serviceList = submitted
      ? (servicesBy.get(id) ?? []).map((row) => String(row.service_type))
      : Array.isArray(answers.services) ? (answers.services as string[]) : [];
    const years = pick(cleaner.years_experience as number | null, "years_experience");
    const band = HOURS_BANDS[String(pick(cleaner.preferred_hours_band as string | null, "preferred_hours_band") ?? "")];

    // Availability windows.
    const windows = submitted
      ? (availabilityBy.get(id) ?? []).map((row) => ({ day: Number(row.day_of_week), end: String(row.end_time), start: String(row.start_time) }))
      : Array.isArray(answers.availability)
        ? (answers.availability as Row[])
            .filter((row) => row.is_available)
            .map((row) => ({ day: Number(row.day_of_week), end: String(row.end_time ?? ""), start: String(row.start_time ?? "") }))
        : [];
    const hour = (value: string) => Number(value.slice(0, 2)) + Number(value.slice(3, 5) || 0) / 60;
    const hasWindows = windows.length > 0;
    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const prefs = submitted
      ? ((cleaner.booking_preferences as string[] | null) ?? [])
      : Array.isArray(answers.booking_preferences) ? (answers.booking_preferences as string[]) : [];
    const priorWork = pick(cleaner.prior_work_type as string | null, "prior_work_type");

    // Progress for unfinished applications.
    const examPassed = Boolean(cleaner.skills_exam_passed) || (examsBy.get(id) ?? []).some((row) => row.passed);
    const progressStep = prog?.furthest_step ? String(prog.furthest_step) : null;
    let stepRank = progressStep ? STEP_ORDER.indexOf(progressStep) + 1 : 0;
    let furthestStep = progressStep ? STEP_LABELS[progressStep] ?? progressStep : "No progress saved";
    const signals: Array<[number, string]> = [
      [examPassed ? 10 : 0, STEP_LABELS.quiz],
      [docFolders.has(id) ? 8 : 0, "Uploading ID / tax / DBS (steps 7–9)"],
      [photoFolders.has(id) ? 6 : 0, STEP_LABELS.photo],
      [cleaner.interview_scheduled_at ? 2 : 0, STEP_LABELS.appointment],
    ];
    for (const [rank, label] of signals) {
      if (rank > stepRank) {
        stepRank = rank;
        furthestStep = label;
      }
    }
    if (submitted) {
      stepRank = 14;
      furthestStep = "Application submitted";
    }

    const stageRow = { ...cleaner, created_at: profile.created_at, skills_exam_passed: examPassed };
    const blockers = cleanerApprovalBlockers(stageRow).filter((item) => submitted || item !== "Application submission");
    const lastLogin = signIns.get(id) ?? null;
    const daysSinceLogin = lastLogin ? Math.floor((now.getTime() - Date.parse(lastLogin)) / DAY) : null;
    const daysSinceSignup = Math.floor((now.getTime() - Date.parse(String(profile.created_at))) / DAY);
    const inactive = approved ? daysSinceLogin == null || daysSinceLogin >= 30 : daysSinceLogin == null || daysSinceLogin >= 14;
    const needsTraining = submitted
      ? cleaner.skills_assessment_status === "additional_assessment" || (years != null && years < 1)
      : null;
    const specialistReady = submitted
      ? serviceList.some((s) => SPECIALIST.has(s)) && (years ?? 0) >= 2 && cleaner.skills_assessment_status !== "additional_assessment"
      : null;
    const contactRows = (contactsBy.get(id) ?? []).map((row) => ({
      at: String(row.created_at),
      by: (one(row.author as Row | Row[]) as Row | null)?.full_name as string || "Admin",
      note: (row.note as string | null) ?? null,
      outcome: row.outcome as ContactOutcome,
    }));

    let recommendedAction: string;
    if (approved) {
      const missing = [!hasWindows && "availability", !areaCodes.length && "working areas"].filter(Boolean);
      recommendedAction = missing.length
        ? `Ask them to add ${missing.join(" and ")}`
        : cleaner.stripe_onboarding_complete
          ? "Ready for jobs"
          : "Ready – ask them to set up payouts";
    } else if (submitted) {
      recommendedAction = `Clear: ${blockers.slice(0, 3).join("; ")}`;
    } else if (contactRows[0]?.outcome === "not_interested") {
      recommendedAction = "Not interested – close the account if no change";
    } else if (stepRank >= 8) {
      recommendedAction = "Call – close to finishing";
    } else if (stepRank >= 2) {
      recommendedAction = "Call or WhatsApp – encourage them to finish";
    } else if (daysSinceSignup > 21) {
      recommendedAction = "Last reminder, then close if no reply in 14 days";
    } else {
      recommendedAction = "Remind them to start their application";
    }

    const towns = Array.from(
      new Set(
        WORKFORCE_PLACES.filter((place) => areaCodes.some((code) => place.districts.includes(code))).map((place) => place.name),
      ),
    );

    return {
      afternoons: hasWindows ? windows.some((w) => hour(w.start) < 17 && hour(w.end) > 12) : null,
      areas: areaCodes,
      autoReminders: remindersBy.get(id) ?? 0,
      availabilityDays: hasWindows
        ? Array.from(new Set(windows.map((w) => w.day)))
            .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
            .map((day) => dayNames[day])
            .join(" ")
        : null,
      bookingPreferences: prefs,
      canCarryKit: (() => {
        const value = pick(cleaner.can_transport_equipment as string | null, "can_transport_equipment");
        return value === "yes" ? "Yes" : value === "no" ? "No" : null;
      })(),
      contacts: contactRows,
      daysSinceLogin,
      daysSinceSignup,
      email,
      equipmentTypes: ((pick(cleaner.equipment_owned as string[] | null, "equipment_owned") ?? []) as string[]).filter(
        (item) => !item.startsWith("Other"),
      ),
      estHours: band?.estimate ?? null,
      evenings: hasWindows ? windows.some((w) => hour(w.end) > 17) : null,
      excluded: Boolean(cleaner.exclude_from_reports) || isSeedEmail(email),
      experienceLevel:
        years == null ? null : years < 1 ? "Under 1 year" : years < 3 ? "1–2 years" : years < 6 ? "3–5 years" : "6+ years",
      furthestStep,
      group,
      hoursBand: band?.label ?? null,
      hoursType: band?.type ?? null,
      id,
      inactive,
      kit,
      lastLogin,
      locationSource,
      milesFromBirmingham: centre ? Math.round(milesBetween(centre, BIRMINGHAM_CENTRE) * 10) / 10 : null,
      mornings: hasWindows ? windows.some((w) => hour(w.start) < 12) : null,
      name: String(profile.full_name || "Cleaner"),
      needsTraining,
      outstanding: approved ? [] : blockers,
      ownEquipment: equipment == null ? null : owns(equipment) ? (equipment === "some" ? "Some" : "Yes") : "No",
      ownProducts: products == null ? null : owns(products) ? (products === "some" ? "Some" : "Yes") : "No",
      payoutsReady: Boolean(cleaner.stripe_onboarding_complete),
      phone: (profile.phone as string | null) ?? null,
      points,
      priorWork,
      radiusMiles,
      recommendedAction,
      services: serviceList.map((s) => SERVICE_LABELS[s] ?? s),
      shortNotice: submitted || fromProgress ? (prefs.length ? prefs.includes("short_notice") : null) : null,
      specialistReady,
      stage: PIPELINE_STAGE_LABELS[cleanerPipelineStage(stageRow)],
      stepRank,
      town: towns.length ? towns.join(", ") : null,
      transport,
      available: approved && hasWindows && areaCodes.length > 0,
      regularWork: prefs.length ? prefs.includes("regular") : null,
      weekdays: hasWindows ? windows.some((w) => w.day >= 1 && w.day <= 5) : null,
      weekends: hasWindows ? windows.some((w) => w.day === 0 || w.day === 6) : null,
      yearsExperience: years,
    };
  });

  const counted = cleaners.filter((cleaner) => !cleaner.excluded);
  const bookingPoints: WorkforceBookingPoint[] = (bookings.data ?? []).flatMap((row) => {
    const address = one(row.address as Row | Row[]) as Row | null;
    if (address?.latitude == null || address.longitude == null) return [];
    const upcoming = String(row.scheduled_date) >= today;
    return [
      {
        lat: Number(address.latitude),
        lng: Number(address.longitude),
        missed: !upcoming && row.status === "pending_match",
        postcode: String(address.postcode ?? "").split(" ")[0]!.toUpperCase(),
        upcoming,
        waiting: upcoming && row.status === "pending_match",
      },
    ];
  });

  const places: WorkforcePlaceCoverage[] = WORKFORCE_PLACES.map((place): WorkforcePlaceCoverage => {
    const approved = counted.filter((c) => c.group === "Approved and ready" && listedOrWithin(c, place));
    const pipeline = counted.filter((c) => c.group === "Submitted, checks in progress" && listedOrWithin(c, place)).length;
    const unfinishedNearby = counted.filter(
      (c) => c.group === "Application not submitted" && c.points.some((p) => milesBetween(p, place) <= 5),
    ).length;
    const nearby = bookingPoints.filter((b) => milesBetween(b, place) <= 5);
    const coverage = approved.length >= 3 ? "Strong" : approved.length >= 1 ? "Limited" : "None";
    const limitations: string[] = [];
    if (approved.length) {
      if (!approved.some((c) => c.transport?.startsWith("Drives (own car)"))) limitations.push("no drivers");
      if (!approved.some((c) => c.kit === "Both" || c.kit === "Equipment only")) limitations.push("no own equipment");
      if (!approved.some((c) => c.weekends)) limitations.push("no weekend cover");
    }
    const miles = Math.round(milesBetween(place, BIRMINGHAM_CENTRE) * 10) / 10;
    const recommendation =
      coverage === "Strong"
        ? limitations.length ? `Enough cleaners, but ${limitations.join(", ")}` : "Covered – keep backups"
        : coverage === "Limited"
          ? "Recruit 1–2 more for backup"
          : nearby.length
            ? "Priority: customers here, no cleaner"
            : miles <= 25
              ? "Recruit – inside the core area"
              : "Recruit when demand grows";
    return {
      approved: approved.map((c) => c.name),
      bookings: nearby.length,
      coverage,
      districts: place.districts,
      lat: place.lat,
      lng: place.lng,
      limitations,
      miles,
      name: place.name,
      pipeline,
      recommendation: pipeline && coverage !== "Strong" ? `${recommendation} (${pipeline} awaiting checks here)` : recommendation,
      unfinishedNearby,
      waiting: nearby.filter((b) => b.waiting).length,
    };
  }).filter((place) => place.miles <= RECRUITMENT_RADIUS_MILES);

  const strongPlaces = places.filter((p) => p.coverage === "Strong");
  const waitingInCoveredAreas = bookingPoints.filter(
    (b) => b.waiting && strongPlaces.some((p) => milesBetween(b, p) <= 5),
  ).length;
  const readiness = buildReadiness({
    bookingRows: (bookings.data ?? []) as Row[],
    waitingInCoveredAreas,
    cleaners: counted,
    now,
    places,
  });

  return { bookings: bookingPoints, cleaners, generatedAt: now.toISOString(), places, readiness };
}

/** Assumed weekly hours for an approved cleaner who chose "flexible" or gave no band. */
const ASSUMED_FLEXIBLE_HOURS = 10;

/**
 * Section 8 of the workforce brief: is there enough cover, where are the gaps,
 * and where should the next recruitment campaign go. Worked out from live
 * bookings and approved cleaners; every assumption is stated in the text.
 */
function buildReadiness({
  bookingRows,
  cleaners,
  now,
  places,
  waitingInCoveredAreas,
}: {
  bookingRows: Row[];
  waitingInCoveredAreas: number;
  cleaners: WorkforceCleaner[];
  now: Date;
  places: WorkforcePlaceCoverage[];
}): WorkforceReadiness {
  const today = now.toISOString().slice(0, 10);
  const daysAgo = (n: number) => new Date(now.getTime() - n * DAY).toISOString().slice(0, 10);
  const daysAhead = (n: number) => new Date(now.getTime() + n * DAY).toISOString().slice(0, 10);
  const hoursOf = (row: Row) => Number(row.estimated_duration_hours ?? 2) || 2;
  const date = (row: Row) => String(row.scheduled_date);

  const available = cleaners.filter((c) => c.available);
  const approved = cleaners.filter((c) => c.group === "Approved and ready");
  const pipeline = cleaners.filter((c) => c.group === "Submitted, checks in progress");
  const supplyAssumed = available.filter((c) => c.estHours == null).length;
  const supplyHoursPerWeek = available.reduce((sum, c) => sum + (c.estHours ?? ASSUMED_FLEXIBLE_HOURS), 0);

  const last30 = bookingRows.filter((r) => date(r) >= daysAgo(30) && date(r) < today);
  const next28 = bookingRows.filter((r) => date(r) >= today && date(r) < daysAhead(28));
  const bookedHoursPerWeek = Math.round((last30.reduce((s, r) => s + hoursOf(r), 0) / 30) * 7 * 10) / 10;
  const upcomingHoursPerWeek = Math.round((next28.reduce((s, r) => s + hoursOf(r), 0) / 28) * 7 * 10) / 10;
  const waitingUpcoming = bookingRows.filter((r) => date(r) >= today && r.status === "pending_match").length;
  const missedLast90 = bookingRows.filter((r) => date(r) < today && r.status === "pending_match").length;
  const demandHours = Math.max(bookedHoursPerWeek, upcomingHoursPerWeek);

  let demand: WorkforceReadiness["demand"];
  const base = {
    availableCleaners: available.length,
    bookedHoursPerWeek,
    missedLast90,
    supplyAssumed,
    supplyHoursPerWeek,
    upcomingHoursPerWeek,
    waitingUpcoming,
  };
  const hoursLine = `${available.length} approved cleaners are available, offering about ${supplyHoursPerWeek} hours a week${
    supplyAssumed ? ` (${supplyAssumed} chose “flexible” or gave no hours; counted as ${ASSUMED_FLEXIBLE_HOURS} h each)` : ""
  }. Demand is about ${bookedHoursPerWeek} h/week over the last 30 days and ${upcomingHoursPerWeek} h/week booked for the next 4 weeks.`;
  if (missedLast90 || waitingUpcoming) {
    demand = {
      ...base,
      detail: `${hoursLine} In total hours we have enough, but ${missedLast90} booking${missedLast90 === 1 ? "" : "s"} in the last 90 days never got a cleaner and ${waitingUpcoming} upcoming ${waitingUpcoming === 1 ? "is" : "are"} still waiting.${
        waitingInCoveredAreas
          ? ` ${waitingInCoveredAreas} of the waiting bookings are in areas with 3+ approved cleaners, so cleaners there are not taking them up: Operations should find out why (time, distance, job type) and chase acceptance.`
          : " The shortage is about where cleaners are and when they work, not how many hours they offer."
      }`,
      status: waitingUpcoming ? "bad" : "warn",
      title: "Not yet: bookings are going unmatched",
    };
  } else if (supplyHoursPerWeek >= demandHours * 2) {
    demand = { ...base, detail: `${hoursLine} That is at least twice current demand.`, status: "good", title: "Yes, with room to grow" };
  } else if (supplyHoursPerWeek >= demandHours * 1.2) {
    demand = { ...base, detail: `${hoursLine} Enough today, but little room for growth.`, status: "warn", title: "Just about" };
  } else {
    demand = { ...base, detail: `${hoursLine} Demand is close to or above what approved cleaners offer.`, status: "bad", title: "No: demand is close to capacity" };
  }

  // Where to recruit: score places with weak cover by demand and distance.
  const recruit = places
    .filter((p) => p.coverage !== "Strong")
    .map((p) => {
      const score =
        p.waiting * 4 + p.bookings * 2 + (p.coverage === "None" ? 3 : 1) + (p.miles <= 15 ? 3 : p.miles <= 25 ? 2 : 0) - Math.min(p.pipeline, 2);
      const reasons = [
        p.waiting ? `${p.waiting} booking${p.waiting === 1 ? "" : "s"} waiting` : null,
        p.bookings ? `${p.bookings} booking${p.bookings === 1 ? "" : "s"} nearby in 90 days` : null,
        p.coverage === "None" ? "no approved cleaner" : `only ${p.approved.length} approved`,
        p.miles <= 25 ? "inside the 25-mile core" : null,
        p.pipeline ? `${p.pipeline} awaiting checks` : null,
      ].filter(Boolean);
      return { coverage: p.coverage, miles: p.miles, name: p.name, reason: reasons.join(", "), score };
    })
    .sort((a, b) => b.score - a.score || a.miles - b.miles)
    .slice(0, 10);

  const limited = places
    .filter((p) => p.coverage === "Strong" && p.limitations.length)
    .map((p) => ({ lacks: p.limitations, name: p.name }));

  // Services: approved cleaners offering each one against bookings asking for it.
  const serviceDemand = new Map<string, number>();
  for (const row of bookingRows) {
    const label = SERVICE_LABELS[String(row.service_type)] ?? String(row.service_type);
    serviceDemand.set(label, (serviceDemand.get(label) ?? 0) + 1);
  }
  const services = Object.values(SERVICE_LABELS)
    .map((label) => {
      const offering = available.filter((c) => c.services.includes(label)).length;
      const bookingsFor = serviceDemand.get(label) ?? 0;
      const inPipeline = pipeline.filter((c) => c.services.includes(label)).length;
      const status: WorkforceReadiness["services"][number]["status"] =
        offering === 0 ? "No cleaner" : bookingsFor > 0 && offering < 3 ? "At risk" : offering < 3 ? "Thin" : "OK";
      return { approved: offering, bookings: bookingsFor, label, pipeline: inPipeline, status };
    })
    .sort((a, b) => {
      const rank = { "No cleaner": 0, "At risk": 1, Thin: 2, OK: 3 };
      return rank[a.status] - rank[b.status] || b.bookings - a.bookings;
    });

  // Backup: places with customers but fewer than two approved cleaners, and the busiest day.
  const thinPlaces = places
    .filter((p) => p.bookings > 0 && p.approved.length < 2)
    .map((p) => ({ approved: p.approved.length, bookings: p.bookings, name: p.name }));
  const perDay = new Map<string, number>();
  for (const row of bookingRows) perDay.set(date(row), (perDay.get(date(row)) ?? 0) + 1);
  const busiestDay = Math.max(0, ...Array.from(perDay.values()));
  const weekendCleaners = available.filter((c) => c.weekends).length;
  const backupOk = !thinPlaces.length && available.length >= busiestDay * 2;
  const backup: WorkforceReadiness["backup"] = {
    detail: `The busiest day had ${busiestDay} booking${busiestDay === 1 ? "" : "s"}; ${available.length} cleaners are available (${weekendCleaners} at weekends). ${
      thinPlaces.length
        ? `${thinPlaces.length} place${thinPlaces.length === 1 ? " has" : "s have"} customers but fewer than 2 approved cleaners, so one cancellation leaves no cover there.`
        : "Every place with customers has at least 2 approved cleaners."
    }`,
    status: backupOk ? "good" : thinPlaces.length > 2 || available.length < busiestDay * 2 ? "bad" : "warn",
    thinPlaces,
    title: backupOk ? "Yes, for current volumes" : "No: backup is thin",
  };

  // Next campaign: the top places plus the kind of cleaner we are short of.
  const share = (pred: (c: WorkforceCleaner) => boolean) => (approved.length ? approved.filter(pred).length / approved.length : 0);
  const profile = [
    share((c) => Boolean(c.transport?.startsWith("Drives (own car)"))) < 0.5 ? "drivers with their own car" : null,
    share((c) => c.kit === "Both" || c.kit === "Equipment only") < 0.5 ? "cleaners with their own equipment" : null,
    share((c) => Boolean(c.weekends)) < 0.5 ? "weekend availability" : null,
    ...services.filter((s) => s.status === "At risk" || (s.status === "No cleaner" && s.bookings)).map((s) => `${s.label.toLowerCase()} experience`),
  ].filter((item): item is string => Boolean(item));
  const focus = recruit.slice(0, 3).map((r) => r.name);
  const campaign: WorkforceReadiness["campaign"] = {
    detail: focus.length
      ? `Concentrate on ${focus.join(", ")}${profile.length ? `, looking for ${profile.join(", ")}` : ""}. ${
          pipeline.length ? `Also clear the ${pipeline.length} applications awaiting checks first: it is the quickest way to add cleaners.` : ""
        }`
      : "Every place within reach has strong cover. Keep recruiting backups where bookings grow.",
    focus,
    profile,
    status: focus.length ? "warn" : "good",
    title: focus.length ? `Next campaign: ${focus[0]}` : "No urgent gaps",
  };

  return { backup, campaign, demand, limited, recruit, services };
}

export function workforceRegisterCsv(cleaners: WorkforceCleaner[]) {
  const yn = (value: boolean | null) => (value == null ? "Not recorded" : value ? "Yes" : "No");
  const rec = (value: string | number | null | undefined) => (value == null || value === "" ? "Not recorded" : String(value));
  const header = [
    "Name", "Email", "Phone", "Counted in report", "Workforce group", "Platform stage", "Furthest step", "Days since sign-up",
    "Last login", "Inactive", "Postcode districts", "Location from", "Town / area", "Miles from Birmingham", "Max travel (miles)",
    "Transport", "Can carry kit", "Own equipment", "Own products", "Equipment & products", "Equipment types", "Years experience",
    "Experience level", "Previous professional cleaning", "Services", "Needs training", "Specialist-ready", "Hours band",
    "Est. hours/week", "Full/part time", "Days", "Weekends", "Mornings", "Afternoons", "Evenings", "Short notice",
    "Regular clients", "Payouts set up", "Outstanding items", "Auto reminders", "Last contact", "Recommended action",
  ];
  const rows = cleaners.map((c) => [
    c.name, c.email, c.phone ?? "", c.excluded ? "No (test account)" : "Yes", c.group, c.stage, c.furthestStep, c.daysSinceSignup,
    c.lastLogin?.slice(0, 10) ?? "Never", c.inactive ? "Yes" : "No", rec(c.areas.join(" ")), rec(c.locationSource), rec(c.town),
    rec(c.milesFromBirmingham), rec(c.radiusMiles), rec(c.transport), rec(c.canCarryKit), rec(c.ownEquipment), rec(c.ownProducts),
    rec(c.kit), c.equipmentTypes.join(", "), rec(c.yearsExperience), rec(c.experienceLevel), rec(c.priorWork),
    rec(c.services.join(", ")), yn(c.needsTraining), yn(c.specialistReady), rec(c.hoursBand), rec(c.estHours), rec(c.hoursType),
    rec(c.availabilityDays), yn(c.weekends), yn(c.mornings), yn(c.afternoons), yn(c.evenings), yn(c.shortNotice),
    c.bookingPreferences.length ? (c.bookingPreferences.includes("regular") ? "Yes" : "No") : "Not recorded",
    c.payoutsReady ? "Yes" : "No", c.outstanding.join("; "), c.autoReminders,
    c.contacts[0] ? `${c.contacts[0].at.slice(0, 10)} ${CONTACT_OUTCOMES[c.contacts[0].outcome]}` : "", c.recommendedAction,
  ]);
  const cell = (value: unknown) => {
    const text = String(value ?? "");
    // Neutralise spreadsheet formulas in user-entered text.
    const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [header, ...rows].map((row) => row.map(cell).join(",")).join("\n");
}
