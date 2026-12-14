import {
  MAX_RIGHT_TO_WORK_DOCUMENT_PAGES,
  normaliseShareCode,
  rightToWorkIssue,
  type RightToWorkRoute,
} from "@/lib/cleaner/right-to-work";
import { getRequestUser } from "@/lib/supabase/request-client";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { z } from "zod";

import { listTakenInterviewSlots } from "@/lib/cleaner/interview-availability";
import {
  formatInterviewSlot,
  interviewEarliestStartsAt,
  INTERVIEW_WINDOW_DAYS,
  isBookableInterviewSlot,
  upcomingInterviewDays,
} from "@/lib/cleaner/interview-slots";
import {
  CLEANER_AGREEMENT_DOCS,
  digitsOnly,
  generateApplicationReference,
  isAcceptableInsuranceCover,
  isPastDateIso,
  isValidUtr,
  namesLikelyMatch,
  normalizeInsuranceCoverAmount,
  normaliseNiNumber,
  parseTransportModes,
} from "@/lib/cleaner/onboarding-compliance";
import {
  CLEANER_TAX_REFERENCE_METHODS,
  cleanerOnboardingTaxReferenceIssue,
  cleanerOnboardingTaxReferenceMethod,
} from "@/lib/cleaner/tax-reference";
import {
  CHARTER_AGREEMENTS,
  SKILLS_EXAM_PASS_SCORE,
} from "@/lib/cleaner/skills-exam";
import { checkOnboardingSkillsExam } from "@/lib/cleaner/skills-exam-attempts";
import {
  hasAnyDocument,
  MAX_DOCUMENT_FILES,
  parseDocumentList,
  serializeDocumentList,
} from "@/lib/cleaner/document-urls";
import { ownStoragePath } from "@/lib/storage/own-object";
import { trackUserActivity } from "@/lib/analytics/user-activity";
import {
  resolveAdminNotificationEmail,
  sendBrandedEmail,
} from "@/lib/email/send-email";
import {
  createInAppNotification,
  sendOneSignalNotification,
} from "@/lib/notifications/send";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe/server";
import { upsertZohoLead } from "@/lib/zoho/crm";
import { upsertZohoCandidate } from "@/lib/zoho/recruit";
import { syncCleanerToZoho } from "@/lib/zoho/sync-jobs";

const requiredString = (label: string) =>
  z.string().trim().min(1, `${label} is required`);

const requiredStringList = (label: string) =>
  z
    .array(z.string().trim())
    .transform((items) => items.filter(Boolean))
    .pipe(z.array(z.string()).min(1, label));

const optionalStringList = z
  .array(z.string().trim())
  .transform((items) => items.filter(Boolean))
  .default([]);

/** UK outward code from a full or partial postcode (e.g. B15 2TT → B15). */
function ukOutwardCode(value: string) {
  const cleaned = value.trim().toUpperCase().replace(/\s+/g, " ");
  if (!cleaned) return "";
  const spaced = cleaned.split(" ");
  if (spaced.length >= 2) return spaced[0] ?? "";
  const match = cleaned.match(/^([A-Z]{1,2}\d[A-Z\d]?)/);
  return match?.[1] ?? cleaned;
}

const MAX_RADIUS_MILES = 15;
const MAX_WORKING_DISTRICTS = 6;

const schema = z
  .object({
    accuracy_confirmed: z.literal(true, {
      errorMap: () => ({
        message: "Confirm your application information is accurate",
      }),
    }),
    agreement_keys: z.array(z.string().trim()).default([]),
    availability: z.array(
      z.object({
        day_of_week: z.number().int().min(0).max(6),
        end_time: requiredString("Availability end time"),
        is_available: z.boolean(),
        start_time: requiredString("Availability start time"),
        end_time_2: z.string().trim().optional().default(""),
        start_time_2: z.string().trim().optional().default(""),
      }),
    ),
    bio: z
      .string()
      .trim()
      .max(2000, "Bio is too long")
      .refine(
        (value) => value.length === 0 || value.length >= 20,
        "Bio must be at least 20 characters, or left blank",
      ),
    booking_preferences: optionalStringList,
    can_transport_equipment: z.string().trim().optional().default(""),
    cleaning_skills: optionalStringList,
    cleaning_skills_other: z.string().trim().optional().default(""),
    dbs_certificate_number: z.string().trim().optional().default(""),
    dbs_document_url: z.string().trim().optional().default(""),
    dbs_issued_on: z.string().trim().optional().default(""),
    dbs_path: z.enum(["have", "apply", "waiting"]),
    date_of_birth: z.string().trim().optional().default(""),
    right_to_work_expires_on: z.string().trim().optional().default(""),
    right_to_work_route: z
      .enum(["british_irish", "share_code", ""])
      .optional()
      .default(""),
    right_to_work_document_url: z.string().trim().optional().default(""),
    right_to_work_share_code: z.string().trim().optional().default(""),
    right_to_work_visa_type: z.string().trim().optional().default(""),
    emergency_alt_phone: z.string().trim().optional().default(""),
    emergency_country: z.string().trim().optional().default("United Kingdom"),
    emergency_email: z.string().trim().optional().default(""),
    emergency_informed: z.string().trim().min(1, "Confirm emergency contact notice"),
    emergency_mobile: z.string().trim().min(7, "Enter a valid emergency mobile"),
    emergency_name: z.string().trim().min(2, "Enter emergency contact name"),
    emergency_relationship: z
      .string()
      .trim()
      .min(1, "Choose emergency contact relationship"),
    emergency_relationship_other: z.string().trim().optional().default(""),
    equipment_condition: z.string().trim().optional().default(""),
    equipment_other: z.string().trim().optional().default(""),
    equipment_owned: optionalStringList,
    equipment_ownership: requiredString("Equipment ownership"),
    equipment_transport: z.string().trim().optional().default(""),
    experience_band: z.string().trim().optional().default(""),
    full_name: z.string().trim().min(2, "Full name is required"),
    headshot_url: requiredString("Profile headshot"),
    home_base: z
      .string()
      .trim()
      .min(2, "Enter your home postcode or area"),
    home_base_lat: z.number().finite().nullable(),
    home_base_lng: z.number().finite().nullable(),
    id_document_url: requiredString("Government-issued ID"),
    insurance_certificate_url: z.string().trim().optional().default(""),
    insurance_activity_confirmed: z.boolean().optional().default(false),
    insurance_cover_amount: z.string().trim().optional().default(""),
    insurance_insured_name: z.string().trim().optional().default(""),
    insurance_expiry_date: z.string().trim().optional().default(""),
    // No longer collected in onboarding; kept optional for older drafts.
    insurance_path: z.enum(["have", "none", "unsure"]).optional().default("none"),
    insurance_policy_number: z.string().trim().optional().default(""),
    insurance_provider: z.string().trim().optional().default(""),
    national_insurance_number: z.string().trim().optional().default(""),
    tax_reference_method: z.enum(CLEANER_TAX_REFERENCE_METHODS).nullish(),
    interview_scheduled_at: z
      .string()
      .refine(
        (value) => !Number.isNaN(Date.parse(value)),
        "Choose a valid appointment time.",
      )
      .transform((value) => new Date(Math.floor(Date.parse(value) / 60_000) * 60_000).toISOString()),
    location_tracking_consent_accepted: z.literal(true, {
      errorMap: () => ({ message: "Location consent is required" }),
    }),
    location_tracking_consent_version: z
      .string()
      .trim()
      .default("cleaner-location-consent-v1"),
    marketing_consent: z.boolean().optional().default(false),
    payout_preference: z.enum(["weekly", "monthly"]).optional().default("weekly"),
    phone: z.string().trim().min(7, "Enter a valid phone number"),
    ppe_other: z.string().trim().optional().default(""),
    ppe_owned: optionalStringList,
    preferred_hours_band: z.string().trim().optional().default(""),
    prior_work_duration: z.string().trim().optional().default(""),
    prior_work_employer: z.string().trim().optional().default(""),
    prior_work_summary: z.string().trim().optional().default(""),
    prior_work_type: z.string().trim().optional().default(""),
    products_other: z.string().trim().optional().default(""),
    products_owned: optionalStringList,
    products_ownership: requiredString("Products ownership"),
    safety_acknowledged: z.literal(true, {
      errorMap: () => ({ message: "Acknowledge the safety note" }),
    }),
    services: requiredStringList("Select at least one service"),
    skills_exam_answers: z.record(
      z.string(),
      z.union([
        z.number().int().min(0).max(3),
        z.array(z.number().int().min(0).max(3)).min(1).max(4),
      ]),
    ).optional().default({}),
    reference_company: z.string().trim().optional().default(""),
    reference_contact_ok: z.boolean().optional().default(false),
    reference_email: z.string().trim().optional().default(""),
    reference_name: z.string().trim().optional().default(""),
    reference_phone: z.string().trim().optional().default(""),
    reference_relationship: z.string().trim().optional().default(""),
    specialised_equipment: optionalStringList,
    specialised_other: z.string().trim().optional().default(""),
    specialised_training: z.string().trim().optional().default(""),
    starting_postcode: z.string().trim().optional().default(""),
    training_agreements: z
      .array(z.literal(true))
      .length(CHARTER_AGREEMENTS.length),
    training_certificate_url: z.string().trim().optional().default(""),
    training_completed: optionalStringList,
    training_path: z.enum(["yes", "no", ""]).optional().default(""),
    transport_mode: z.string().trim().optional().default(""),
    utr_clarity_confirmed: z.boolean().optional().default(false),
    utr_document_url: z.string().trim().optional().default(""),
    utr_number: z.string().trim().optional().default(""),
    // Older clients and drafts carry the original UTR path.
    utr_path: z.enum(["have", "none", "unsure", "waiting"]).optional().default("none"),
    verification_flags: z.record(z.unknown()).optional().default({}),
    working_areas: z
      .array(z.string().trim())
      .max(MAX_WORKING_DISTRICTS - 1)
      .transform((items) =>
        items.map((item) => item.toUpperCase()).filter(Boolean),
      ),
    working_radius_miles: z.number().min(1).max(MAX_RADIUS_MILES),
    years_experience: z.number().int().min(0).max(60),
  })
  .superRefine((value, ctx) => {
    const taxReferenceIssue = cleanerOnboardingTaxReferenceIssue(value);
    if (taxReferenceIssue) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: taxReferenceIssue.message,
        path: [taxReferenceIssue.field],
      });
    }

    const rightToWork = rightToWorkIssue({
      date_of_birth: value.date_of_birth ?? "",
      right_to_work_expires_on: value.right_to_work_expires_on ?? "",
      right_to_work_route: (value.right_to_work_route ?? "") as RightToWorkRoute | "",
      right_to_work_share_code: value.right_to_work_share_code ?? "",
      right_to_work_visa_type: value.right_to_work_visa_type ?? "",
    });
    if (rightToWork) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: rightToWork,
        path: ["right_to_work_route"],
      });
    }

    if (value.dbs_path === "have") {
      if (!value.dbs_certificate_number) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Enter your DBS certificate number",
          path: ["dbs_certificate_number"],
        });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value.dbs_issued_on ?? "")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Enter the DBS issue date",
          path: ["dbs_issued_on"],
        });
      }
      if (!hasAnyDocument(value.dbs_document_url ?? "")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Upload at least one page of your DBS certificate",
          path: ["dbs_document_url"],
        });
      }
    }

    if (value.insurance_path === "have") {
      if (!value.insurance_provider) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Enter your insurance provider",
          path: ["insurance_provider"],
        });
      }
      if (!value.insurance_policy_number) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Enter your policy number",
          path: ["insurance_policy_number"],
        });
      }
      if (!isAcceptableInsuranceCover(value.insurance_cover_amount ?? "")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            value.insurance_cover_amount === "other" ||
            !value.insurance_cover_amount
              ? "Enter your cover amount (minimum £1 million)"
              : "Cover must be at least £1 million Public Liability",
          path: ["insurance_cover_amount"],
        });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value.insurance_expiry_date ?? "")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Enter the policy expiry date",
          path: ["insurance_expiry_date"],
        });
      } else if (isPastDateIso(value.insurance_expiry_date ?? "")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Insurance expiry must be today or in the future",
          path: ["insurance_expiry_date"],
        });
      }
      if (!value.insurance_certificate_url) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Upload your insurance certificate",
          path: ["insurance_certificate_url"],
        });
      }
    }

    if (value.insurance_path === "have") {
      if (!value.insurance_insured_name) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Enter the name on your insurance policy",
          path: ["insurance_insured_name"],
        });
      }
      if (!value.insurance_activity_confirmed) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Confirm your policy covers professional cleaning",
          path: ["insurance_activity_confirmed"],
        });
      }
    }

    if (
      value.emergency_relationship === "other" &&
      value.emergency_relationship_other.length < 2
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Describe your emergency contact's relationship to you",
        path: ["emergency_relationship_other"],
      });
    }

    {
      const travel = parseTransportModes(value.transport_mode ?? "");
      if (travel.modes.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Select at least one way you usually travel to cleaning jobs",
          path: ["transport_mode"],
        });
      } else if (
        travel.modes.includes("other") &&
        travel.otherText.length < 2
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Describe how else you usually travel to cleaning jobs",
          path: ["transport_mode"],
        });
      }
    }

    const missingAgreements = CLEANER_AGREEMENT_DOCS.filter(
      (doc) => !value.agreement_keys.includes(doc.key),
    );
    if (missingAgreements.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Accept every agreement before submitting",
        path: ["agreement_keys"],
      });
    }
  });

/** Keep "Other" free text only when the Other chip is selected. */
function otherText(selected: string[], text: string) {
  return selected.some((item) => item.toLowerCase().startsWith("other"))
    ? text || null
    : null;
}

type AvailabilityInput = {
  day_of_week: number;
  end_time: string;
  end_time_2?: string;
  is_available: boolean;
  start_time: string;
  start_time_2?: string;
};

/** One DB row per range; unique on (cleaner, day, start, end). */
function flattenAvailability(days: AvailabilityInput[]) {
  const rows = new Map<
    string,
    {
      day_of_week: number;
      end_time: string;
      is_available: boolean;
      start_time: string;
    }
  >();
  for (const day of days) {
    const ranges = [{ end: day.end_time, start: day.start_time }];
    if (
      day.is_available &&
      day.start_time_2 &&
      day.end_time_2 &&
      day.start_time_2 < day.end_time_2
    ) {
      ranges.push({ end: day.end_time_2, start: day.start_time_2 });
    }
    for (const range of ranges) {
      rows.set(`${day.day_of_week}|${range.start}|${range.end}`, {
        day_of_week: day.day_of_week,
        end_time: range.end,
        is_available: day.is_available,
        start_time: range.start,
      });
    }
  }
  return Array.from(rows.values());
}

function reviewStatusForSubmitted(hasMaterial: boolean) {
  return hasMaterial ? ("pending" as const) : ("missing" as const);
}

const appointmentUnavailableMessage = "That appointment time is no longer available. Choose another.";

function appointmentError(error: string, status: number) {
  return NextResponse.json({ code: "appointment_selection_required", error }, { status });
}

async function getTakenSlots(cleanerId: string) {
  return listTakenInterviewSlots(cleanerId).catch((error) => {
    Sentry.captureException(error);
    return null;
  });
}

function availabilityError() {
  return NextResponse.json(
    { error: "Couldn’t check appointment availability. Try again in a moment." },
    { status: 503 },
  );
}

export async function GET(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const taken = await getTakenSlots(user.id);
  if (!taken) return availabilityError();
  const days = upcomingInterviewDays(new Date(), taken, INTERVIEW_WINDOW_DAYS);
  return NextResponse.json({
    days,
    slots: days.slice(0, 8).flatMap((day) =>
      day.slots.map((slot) => ({
        label: `${day.label} · ${slot.label}`,
        startsAt: slot.startsAt,
      })),
    ),
  });
}

export async function POST(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("role,email,stripe_account_id")
    .eq("id", user.id)
    .single();
  if (profile?.role !== "cleaner") {
    return NextResponse.json({ error: "Cleaner account required" }, { status: 403 });
  }

  const { data: existingProfile, error: profileError } = await admin
    .from("cleaner_profiles")
    .select("onboarding_complete,verification_flags,application_reference,interview_scheduled_at")
    .eq("id", user.id)
    .maybeSingle();
  if (!existingProfile || profileError) {
    if (profileError) Sentry.captureException(profileError);
    return NextResponse.json(
      { error: "Couldn’t load your application. Refresh the page and try again." },
      { status: 503 },
    );
  }
  if (existingProfile.onboarding_complete) return applicationReceipt(existingProfile);

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json(
      { error: issue?.message ?? "Complete every onboarding step.", field: typeof issue?.path[0] === "string" ? issue.path[0] : undefined },
      { status: 400 },
    );
  }

  const value = parsed.data;
  const taxReferenceMethod = cleanerOnboardingTaxReferenceMethod(value);
  const usesUtr = taxReferenceMethod === "utr";
  const nationalInsuranceNumber = usesUtr ? null : normaliseNiNumber(value.national_insurance_number);
  const utrNumber = usesUtr && isValidUtr(value.utr_number) ? digitsOnly(value.utr_number) : null;
  let utrDocumentUrl: string | null = null;
  if (usesUtr) {
    const files = parseDocumentList(value.utr_document_url);
    const paths = files.map((file) => {
      try {
        return ownStoragePath("cleaner-documents", file, user.id);
      } catch {
        return null;
      }
    });
    if (!paths.length || paths.length > MAX_DOCUMENT_FILES || paths.some((path) => !path)) {
      return NextResponse.json(
        { error: "Upload your UTR proof again.", field: "utr_document_url" },
        { status: 400 },
      );
    }
    utrDocumentUrl = serializeDocumentList(paths);
  }

  const taken = await getTakenSlots(user.id);
  if (!taken) return availabilityError();
  const nowForAppointment = new Date();
  const appointmentTime = Date.parse(parsed.data.interview_scheduled_at);
  if (appointmentTime <= nowForAppointment.getTime()) {
    return appointmentError("That appointment time has passed. Choose a new time.", 400);
  }
  if (appointmentTime <= interviewEarliestStartsAt(nowForAppointment).getTime()) {
    return appointmentError("Choose a time at least 48 hours from now.", 400);
  }
  if (!isBookableInterviewSlot(parsed.data.interview_scheduled_at, taken, nowForAppointment)) {
    return appointmentError(appointmentUnavailableMessage, 409);
  }

  const exam = await checkOnboardingSkillsExam(admin, user.id, parsed.data.skills_exam_answers)
    .catch((error) => {
      Sentry.captureException(error);
      return null;
    });
  if (!exam) {
    return NextResponse.json(
      { error: "We couldn’t check your saved skills result. Try submitting again in a moment." },
      { status: 503 },
    );
  }
  if (exam.outcome === "locked") {
    return NextResponse.json(
      {
        code: "skills_check_required",
        error: `The skills check is locked until ${new Date(exam.lockedUntil).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" })}. Re-read the training, then try again.`,
      },
      { status: 423 },
    );
  }
  if (exam.outcome === "failed") {
    return NextResponse.json(
      {
        code: "skills_check_required",
        error: `Skills check: you scored ${exam.score}/${exam.total}. You need ${SKILLS_EXAM_PASS_SCORE}/${exam.total} to continue. Review the questions and check your answers again.`,
      },
      { status: 400 },
    );
  }

  let stripeOnboardingComplete = false;

  if (profile.stripe_account_id && process.env.STRIPE_SECRET_KEY) {
    try {
      const stripeAccount = await getStripe().accounts.retrieve(
        profile.stripe_account_id,
      );
      stripeOnboardingComplete = Boolean(
        stripeAccount.details_submitted && stripeAccount.payouts_enabled,
      );
    } catch (stripeError) {
      Sentry.captureException(stripeError);
    }
  }

  const interviewWhen = formatInterviewSlot(value.interview_scheduled_at);
  const now = new Date().toISOString();
  const agreementAcceptances = CLEANER_AGREEMENT_DOCS.filter((doc) =>
    value.agreement_keys.includes(doc.key),
  ).map((doc) => ({
    accepted_at: now,
    key: doc.key,
    version: doc.version,
  }));

  const dbsSubmitted =
    value.dbs_path === "have" && hasAnyDocument(value.dbs_document_url);
  const insuranceSubmitted =
    value.insurance_path === "have" && Boolean(value.insurance_certificate_url);

  const verificationFlags: Record<string, unknown> = {
    ...((existingProfile?.verification_flags as Record<string, unknown> | null) ??
      {}),
    ...(value.verification_flags ?? {}),
  };
  if (nationalInsuranceNumber) {
    const { data: duplicateNi } = await admin
      .from("cleaner_profiles")
      .select("id")
      .eq("national_insurance_number", nationalInsuranceNumber)
      .neq("id", user.id)
      .limit(1);
    if ((duplicateNi ?? []).length > 0) {
      return NextResponse.json(
        { error: "That National Insurance number is already on another application.", field: "national_insurance_number" },
        { status: 409 },
      );
    }
  }
  if (utrNumber) {
    const { data: duplicateUtr } = await admin
      .from("cleaner_profiles")
      .select("id")
      .eq("utr_number", utrNumber)
      .neq("id", user.id)
      .limit(1);
    if ((duplicateUtr ?? []).length > 0) {
      verificationFlags.duplicate_utr = true;
    }
  }
  if (
    value.insurance_path === "have" &&
    value.insurance_insured_name &&
    !namesLikelyMatch(value.full_name, value.insurance_insured_name)
  ) {
    verificationFlags.name_mismatch = true;
  }
  if (!usesUtr && verificationFlags.unreadable_doc_kind === "utr") {
    delete verificationFlags.unreadable_doc;
    delete verificationFlags.unreadable_doc_hint;
    delete verificationFlags.unreadable_doc_kind;
  }

  const skillsAssessmentStatus =
    value.years_experience < 1
      ? ("additional_assessment" as const)
      : ("not_required" as const);
  const equipmentStatus = "complete" as const;
  const specialistReviewRequired = false;
  const referenceProvided = Boolean(
    value.reference_name || value.reference_email || value.reference_phone,
  );
  // Right-to-work files are optional; keep only the cleaner's own uploads.
  const rightToWorkDocument =
    value.right_to_work_route
      ? serializeDocumentList(
          parseDocumentList(value.right_to_work_document_url)
            .filter((path) => path.startsWith(`${user.id}/`))
            .slice(0, MAX_RIGHT_TO_WORK_DOCUMENT_PAGES),
        ) || null
      : null;
  const baseUpdate = {
      agreement_acceptances: agreementAcceptances,
      bio: value.bio,
      booking_preferences: [],
      can_transport_equipment: value.can_transport_equipment || null,
      cleaning_skills: [],
      cleaning_skills_other: null,
      dbs_certificate_number:
        value.dbs_path === "have" ? value.dbs_certificate_number || null : null,
      dbs_document_status: reviewStatusForSubmitted(dbsSubmitted),
      dbs_document_url:
        value.dbs_path === "have" ? value.dbs_document_url || null : null,
      dbs_issued_on:
        value.dbs_path === "have" && value.dbs_issued_on
          ? value.dbs_issued_on
          : null,
      dbs_path: value.dbs_path,
      emergency_contact: {
        alt_phone: value.emergency_alt_phone,
        country: value.emergency_country || "United Kingdom",
        email: value.emergency_email,
        informed: value.emergency_informed,
        mobile: value.emergency_mobile,
        name: value.emergency_name,
        relationship: value.emergency_relationship,
        relationship_other:
          value.emergency_relationship === "other"
            ? value.emergency_relationship_other
            : "",
      },
      equipment_condition: null,
      equipment_other: otherText(value.equipment_owned, value.equipment_other),
      equipment_owned: value.equipment_owned,
      equipment_ownership: value.equipment_ownership,
      equipment_status: equipmentStatus,
      equipment_transport: null,
      experience_band: value.experience_band || null,
      headshot_status: "pending",
      headshot_url: value.headshot_url,
      info_accuracy_confirmed_at: now,
      id_document_status: "pending",
      id_document_url: value.id_document_url,
      date_of_birth: value.date_of_birth || null,
      right_to_work_expires_on:
        value.right_to_work_route === "share_code" && value.right_to_work_expires_on
          ? value.right_to_work_expires_on
          : null,
      right_to_work_route: value.right_to_work_route || null,
      right_to_work_share_code:
        value.right_to_work_route === "share_code"
          ? normaliseShareCode(value.right_to_work_share_code)
          : null,
      right_to_work_status: "pending",
      right_to_work_visa_type:
        value.right_to_work_route === "share_code"
          ? value.right_to_work_visa_type || null
          : null,
      right_to_work_restriction: null,
      right_to_work_document_url: rightToWorkDocument,
      insurance_activity_confirmed:
        value.insurance_path === "have"
          ? value.insurance_activity_confirmed
          : null,
      insurance_certificate_url:
        value.insurance_path === "have"
          ? value.insurance_certificate_url || null
          : null,
      insurance_cover_amount:
        value.insurance_path === "have"
          ? normalizeInsuranceCoverAmount(value.insurance_cover_amount ?? "")
          : null,
      insurance_expiry_date:
        value.insurance_path === "have" && value.insurance_expiry_date
          ? value.insurance_expiry_date
          : null,
      insurance_insured_name:
        value.insurance_path === "have"
          ? value.insurance_insured_name || null
          : null,
      insurance_path: value.insurance_path,
      insurance_policy_number:
        value.insurance_path === "have"
          ? value.insurance_policy_number || null
          : null,
      insurance_provider:
        value.insurance_path === "have" ? value.insurance_provider || null : null,
      insurance_status: reviewStatusForSubmitted(insuranceSubmitted),
      interview_scheduled_at: value.interview_scheduled_at,
      interview_status: "awaiting",
      location_tracking_consent_at: now,
      location_tracking_consent_version:
        value.location_tracking_consent_version,
      marketing_consent_at: value.marketing_consent ? now : null,
      national_insurance_number: nationalInsuranceNumber,
      payout_preference: value.payout_preference,
      ppe_other: null,
      ppe_owned: [],
      preferred_hours_band: value.preferred_hours_band || null,
      prior_work_duration: null,
      prior_work_employer: null,
      prior_work_summary: null,
      prior_work_type: null,
      products_other: otherText(value.products_owned, value.products_other),
      products_owned: value.products_owned,
      products_ownership: value.products_ownership,
      reference_company: referenceProvided ? value.reference_company || null : null,
      reference_contact_ok: referenceProvided ? value.reference_contact_ok : null,
      reference_email: referenceProvided ? value.reference_email || null : null,
      reference_name: referenceProvided ? value.reference_name || null : null,
      reference_phone: referenceProvided ? value.reference_phone || null : null,
      reference_relationship: referenceProvided
        ? value.reference_relationship || null
        : null,
      safety_acknowledged_at: now,
      skills_exam_answers: exam.answers,
      skills_exam_completed_at: exam.created_at,
      skills_exam_passed: true,
      skills_assessment_status: skillsAssessmentStatus,
      skills_exam_score: exam.score,
      specialised_equipment: [],
      specialised_other: null,
      specialised_training: null,
      specialist_review_required: specialistReviewRequired,
      starting_postcode: null,
      status: "pending",
      stripe_onboarding_complete: stripeOnboardingComplete,
      training_certificate_url: null,
      training_completed: [],
      training_path: null,
      transport_mode: value.transport_mode || null,
      utr_document_status: reviewStatusForSubmitted(Boolean(utrDocumentUrl)),
      utr_document_url: utrDocumentUrl,
      utr_number: utrNumber,
      utr_path: usesUtr ? "have" : "none",
      utr_verified: false,
      verification_flags: verificationFlags,
      // Column is integer km; fractional values make Postgres reject the whole update.
      working_radius_km: Math.max(
        1,
        Math.round(value.working_radius_miles * 1.609344),
      ),
      years_experience: value.years_experience,
  };

  const homePrefix = ukOutwardCode(value.home_base);
  const areaPrefixes = Array.from(new Set(
    [homePrefix, ...value.working_areas.map(ukOutwardCode)].filter(Boolean),
  ));
  const preferences = {
    p_availability: flattenAvailability(value.availability),
    p_areas: areaPrefixes.map((postcode_prefix) => ({
      latitude: postcode_prefix === homePrefix ? value.home_base_lat : null,
      longitude: postcode_prefix === homePrefix ? value.home_base_lng : null,
      postcode_prefix,
    })),
    p_services: Array.from(new Set(value.services)),
  };

  let application: ApplicationReceipt | null = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const { data, error } = await admin.rpc("submit_cleaner_application", {
      p_application: { ...baseUpdate, application_reference: generateApplicationReference() },
      p_cleaner_id: user.id,
      p_contact: { avatar_url: value.headshot_url, full_name: value.full_name, phone: value.phone },
      ...preferences,
    }).single<ApplicationReceipt>();
    if (error?.code === "23505") {
      if (error.message.includes("cleaner_profiles_interview_slot_idx")) {
        return appointmentError(appointmentUnavailableMessage, 409);
      }
      if (error.message.includes("cleaner_profiles_application_reference_key")) continue;
      if (error.message.includes("cleaner_profiles_national_insurance_number_uidx")) {
        return NextResponse.json(
          { error: "That National Insurance number is already on another application.", field: "national_insurance_number" },
          { status: 409 },
        );
      }
    }
    if (error) Sentry.captureException(error);
    application = data;
    break;
  }
  if (!application) {
    return NextResponse.json(
      { error: "Couldn’t save your application. Your draft is still available. Try again." },
      { status: 503 },
    );
  }
  if (!application.submitted) return applicationReceipt(application);
  const applicationReference = application.application_reference;
  if (!applicationReference) return applicationReceipt(application);

  const { data: admins } = await Promise.resolve(admin
    .from("profiles")
    .select("id")
    .eq("role", "admin")).catch((error) => {
      Sentry.captureException(error);
      return { data: null };
    });
  await Promise.resolve(admin.from("notifications").insert([
    ...(admins ?? []).map((recipient) => ({
      body: `${value.full_name} booked a 30-minute onboarding call for ${interviewWhen}.`,
      data: { cleaner_id: user.id },
      title: "New cleaner application",
      type: "cleaner_application",
      user_id: recipient.id,
    })),
    {
      body: `Your 30-minute onboarding call is booked for ${interviewWhen}.`,
      data: { interview_scheduled_at: value.interview_scheduled_at },
      title: "Appointment booked",
      type: "interview_booked",
      user_id: user.id,
    },
  ])).catch((error) => Sentry.captureException(error));
  await createInAppNotification(
    user.id,
    "cleaner_application_submitted",
    "Application submitted",
    `Thanks, your application ${applicationReference} is under review. You can track progress in your dashboard.`,
    { application_reference: applicationReference },
  ).catch((error) => Sentry.captureException(error));
  try {
    const { data: pushProfile } = await admin
      .from("profiles")
      .select("onesignal_player_id,notification_preferences")
      .eq("id", user.id)
      .maybeSingle();
    const pushPrefs = pushProfile?.notification_preferences as
      | { push?: boolean }
      | undefined;
    if (pushPrefs?.push !== false) {
      await sendOneSignalNotification({
        body: "Your Mundoria cleaner application is under review.",
        data: { application_reference: applicationReference },
        playerId: (pushProfile?.onesignal_player_id as string | null) ?? null,
        title: "Application submitted",
      });
    }
  } catch (pushError) {
    Sentry.captureException(pushError);
  }
  await Promise.resolve(admin.from("admin_alert_queue").insert({
    body: `${value.full_name} applied to clean with Mundoria and booked a 30-minute onboarding call for ${interviewWhen}. Please review their documents before the call.`,
    data: { cleanerName: value.full_name, cleaner_id: user.id, name: value.full_name },
    title: "A cleaner has applied",
    type: "cleaner_application",
  })).catch((error) => Sentry.captureException(error));

  try {
    if (process.env.RESEND_API_KEY && profile.email) {
      await sendBrandedEmail({
        calendar: value.interview_scheduled_at
          ? {
              cleanerId: user.id,
              host: false,
              kind: "interview",
              method: "REQUEST",
              startsAt: value.interview_scheduled_at,
            }
          : false,
        data: {
          appUrl: process.env.NEXT_PUBLIC_APP_URL ?? new URL(request.url).origin,
          firstName: value.full_name.split(" ")[0],
          fullName: value.full_name,
          applicationReference,
          interviewWhen,
          payoutPreference: value.payout_preference,
          workingAreas: areaPrefixes.join(", "),
        },
        template: "cleaner.application_submitted",
        to: profile.email,
      });
    }

    if (process.env.RESEND_API_KEY) {
      const appUrl =
        process.env.NEXT_PUBLIC_APP_URL ?? new URL(request.url).origin;
      await sendBrandedEmail({
        calendar: value.interview_scheduled_at
          ? {
              cleanerId: user.id,
              host: true,
              kind: "interview",
              method: "REQUEST",
              startsAt: value.interview_scheduled_at,
            }
          : false,
        data: {
          appUrl,
          cleanerEmail: profile.email,
          cleanerName: value.full_name,
          applicationReference,
          cleanerUrl: `${appUrl}/admin/cleaners/${user.id}`,
          interviewWhen,
          yearsExperience: value.years_experience,
        },
        template: "admin.cleaner_application_submitted",
        to: resolveAdminNotificationEmail(),
      });
    }
  } catch (emailError) {
    Sentry.captureException(emailError);
  }

  await trackUserActivity({
    eventName: "cleaner_onboarding_submitted",
    metadata: {
      interviewScheduledAt: value.interview_scheduled_at,
      yearsExperience: value.years_experience,
    },
    path: "/cleaner/onboarding",
    userId: user.id,
  });

  const zohoPerson = {
    email: profile.email ?? "",
    fullName: value.full_name,
    phone: value.phone,
    userId: user.id,
  };
  const zohoEnrichment = {
    applicationReference,
    applicationSubmitted: true,
  };
  try {
    await upsertZohoLead(zohoPerson, zohoEnrichment);
  } catch (zohoError) {
    Sentry.captureException(zohoError);
  }
  try {
    await upsertZohoCandidate(zohoPerson, {
      ...zohoEnrichment,
      interviewAt: value.interview_scheduled_at,
    });
  } catch (zohoError) {
    Sentry.captureException(zohoError);
  }
  // Then the full picture: documents, answers, areas, availability.
  await syncCleanerToZoho(user.id);

  return applicationReceipt(application);
}

type ApplicationReceipt = {
  application_reference: string | null;
  interview_scheduled_at: string | null;
  submitted: boolean;
};

function applicationReceipt(application: Omit<ApplicationReceipt, "submitted">) {
  return NextResponse.json({
    application_reference: application.application_reference,
    interview_scheduled_at: application.interview_scheduled_at,
    success: true,
  });
}
