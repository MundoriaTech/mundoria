import { runCronJob } from "@/lib/cron/record-run";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  return runCronJob(request, "apply-rating-holds", async () => {
    const admin = createAdminClient();
    const { data: ratings, error } = await admin
      .from("ratings")
      .select("id")
      .eq("application_status", "pending_hold")
      .lte("dispute_deadline", new Date().toISOString());

    if (error) throw new Error(error.message);

    const results: Array<{
      error?: string;
      id: string;
      status: "applied" | "skipped" | "failed";
    }> = [];

    for (const rating of ratings ?? []) {
      try {
        const { data: applied, error: applyError } = await admin.rpc("resolve_customer_rating", {
          resolution: "release_hold",
          resolution_notes: "Auto-applied after 48-hour dispute window expired.",
          target_rating_id: rating.id,
        });
        if (applyError) throw new Error(applyError.message);
        results.push({ id: rating.id, status: applied ? "applied" : "skipped" });
      } catch (applyError) {
        results.push({
          error:
            applyError instanceof Error
              ? applyError.message
              : "Unable to apply rating.",
          id: rating.id,
          status: "failed",
        });
      }
    }

    return { applied: results.filter((row) => row.status === "applied").length, results };
  });
}
