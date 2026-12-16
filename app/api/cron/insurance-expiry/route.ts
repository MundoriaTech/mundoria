import { runCronJob } from "@/lib/cron/record-run";

// Keep the existing scheduler endpoint until the external job is retired.
export async function GET(request: Request) {
  return runCronJob(request, "insurance-expiry", async () => ({ expired: 0 }));
}
