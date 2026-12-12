import { purgeOldEmailLog, sendConfirmReminders } from "@/lib/bookings/confirm-reminder";
import { runCronJob } from "@/lib/cron/record-run";
import {
  processCheckoutOverdueChases,
  reconcileExpiredHolds,
} from "@/lib/payments/hold-guard";
import {
  autoCompleteFinishedVisits,
  processDueCaptures,
  scheduleMissingCapturesForHeldBookings,
} from "@/lib/payments/lifecycle";

/**
 * Reminds customers to confirm finished visits before their card is charged,
 * ensures held visits have a capture time (day after the booked clean),
 * captures held payments whose next-day UK capture time has arrived,
 * completes visits the customer never confirmed after 48 hours, chases
 * missing checkouts / expired holds, and drops email_log rows older than
 * 12 months.
 */
export async function GET(request: Request) {
  return runCronJob(request, "capture-payments", async () => {
    // Remind first, so nobody is reminded about a charge that just happened.
    const reminders = await sendConfirmReminders().catch(() => ({ reminded: 0 }));
    const captureSchedules = await scheduleMissingCapturesForHeldBookings().catch(
      () => ({ scheduled: 0, scanned: 0 }),
    );
    const result = await processDueCaptures();
    const autoCompleted = await autoCompleteFinishedVisits();
    const expiredHolds = await reconcileExpiredHolds().catch(() => ({
      failures: 0,
      scanned: 0,
      synced: 0,
    }));
    const checkoutChases = await processCheckoutOverdueChases().catch(() => ({
      alerted: 0,
      scanned: 0,
    }));
    await purgeOldEmailLog().catch(() => undefined);
    return {
      ...result,
      autoCompleted,
      captureSchedules,
      ...reminders,
      checkoutChases,
      expiredHolds,
    };
  });
}
