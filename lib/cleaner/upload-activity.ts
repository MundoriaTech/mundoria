import * as Sentry from "@sentry/nextjs";
import { z } from "zod";

const fields = {
  kind: z.enum([
    "id",
    "headshot",
    "dbs",
    "utr",
    "insurance",
    "right_to_work",
    "training",
  ]),
  source: z.enum(["profile", "onboarding"]),
};

export const uploadActivitySchema = z.discriminatedUnion("action", [
  z.object({ ...fields, action: z.literal("selected") }).strict(),
  z.object({ ...fields, action: z.literal("cancelled") }).strict(),
  z
    .object({
      ...fields,
      action: z.literal("failed"),
      stage: z.enum(["validation", "session", "storage", "submission"]),
    })
    .strict(),
]);

export type UploadActivity = z.infer<typeof uploadActivitySchema>;

// Best effort. Never include a filename, path, raw error or document contents.
export function reportUpload(activity: UploadActivity) {
  function fallback() {
    if (activity.action === "failed") {
      Sentry.captureMessage("Cleaner document upload failed", {
        level: "warning",
        tags: {
          kind: activity.kind,
          stage: activity.stage,
          source: activity.source,
        },
      });
    }
  }
  void fetch("/api/activity", {
    method: "POST",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      eventName: "cleaner_upload_activity",
      metadata: activity,
    }),
  })
    .then((response) => {
      if (!response.ok) fallback();
    })
    .catch(fallback);
}
