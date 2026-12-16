import {
  CLEANER_DOCUMENT_LABELS,
  isCleanerDocumentKind,
} from "@/lib/cleaner/document-reviews";
import { uploadActivitySchema } from "@/lib/cleaner/upload-activity";
import { createAdminClient } from "@/lib/supabase/admin";

/** Server-side and client-allowed journey events after signup. */
export const USER_ACTIVITY_EVENTS = [
  "signed_up",
  "email_confirmed",
  "profile_completed",
  "address_saved",
  "booking_step_viewed",
  "booking_created",
  "checkout_payment_started",
  "checkout_payment_failed",
  "cleaner_onboarding_submitted",
  "cleaner_upload_activity",
  "cleaner_document_submitted",
] as const;

export type UserActivityEventName = (typeof USER_ACTIVITY_EVENTS)[number];

export const USER_ACTIVITY_LABELS: Record<UserActivityEventName, string> = {
  address_saved: "Saved an address",
  booking_created: "Created a booking",
  booking_step_viewed: "Viewed a booking step",
  checkout_payment_failed: "Payment step failed",
  checkout_payment_started: "Started paying",
  cleaner_upload_activity: "Document upload activity",
  cleaner_document_submitted: "Sent a document for review",
  cleaner_onboarding_submitted: "Submitted cleaner onboarding",
  email_confirmed: "Confirmed email",
  profile_completed: "Completed profile",
  signed_up: "Signed up",
};

const CLIENT_ALLOWED = new Set<UserActivityEventName>([
  "cleaner_upload_activity",
  "booking_step_viewed",
  "checkout_payment_started",
  "checkout_payment_failed",
]);

export function isUserActivityEventName(
  value: string,
): value is UserActivityEventName {
  return (USER_ACTIVITY_EVENTS as readonly string[]).includes(value);
}

export function isClientAllowedActivityEvent(
  value: string,
): value is UserActivityEventName {
  return isUserActivityEventName(value) && CLIENT_ALLOWED.has(value);
}

export function activityEventLabel(
  eventName: string,
  metadata?: Record<string, unknown> | null,
): string {
  if (
    eventName === "cleaner_document_submitted" &&
    typeof metadata?.kind === "string" &&
    isCleanerDocumentKind(metadata.kind)
  ) {
    return CLEANER_DOCUMENT_LABELS[metadata.kind] + " sent for review";
  }
  if (eventName === "cleaner_upload_activity") {
    const parsed = uploadActivitySchema.safeParse(metadata);
    if (parsed.success) {
      const item = parsed.data;
      const label =
        item.kind === "training"
          ? "Training certificate"
          : CLEANER_DOCUMENT_LABELS[item.kind];
      if (item.action === "selected")
        return label + " selected, awaiting submission";
      if (item.action === "cancelled") return label + " selection cancelled";
      const stages = {
        validation: "checking the file or details",
        session: "checking sign-in",
        storage: "transferring the file",
        submission: "confirming submission",
      };
      return label + " upload failed while " + stages[item.stage];
    }
  }
  if (eventName === "booking_step_viewed") {
    const step = typeof metadata?.step === "string" ? metadata.step : null;
    if (step) {
      return `Booking step: ${step.replaceAll("_", " ")}`;
    }
  }
  if (isUserActivityEventName(eventName)) {
    return USER_ACTIVITY_LABELS[eventName];
  }
  return eventName.replaceAll("_", " ");
}

export async function trackUserActivity(input: {
  eventName: UserActivityEventName;
  metadata?: Record<string, unknown>;
  path?: string | null;
  userId: string;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from("user_activity_events").insert({
      event_name: input.eventName,
      metadata: input.metadata ?? {},
      path: input.path ?? null,
      user_id: input.userId,
    });
    if (error) {
      console.error("[user-activity]", error.message);
    }
  } catch (error) {
    console.error("[user-activity]", error);
  }
}
