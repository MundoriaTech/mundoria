import { processAbandonedBookingReminders } from "@/lib/bookings/drafts";
import { runCronJob } from "@/lib/cron/record-run";

/** Reminds guests who left an email but never finished booking. */
export async function GET(request: Request) {
  return runCronJob(request, "abandoned-booking-reminders", async () => {
    const result = await processAbandonedBookingReminders();
    return { ...result };
  });
}
