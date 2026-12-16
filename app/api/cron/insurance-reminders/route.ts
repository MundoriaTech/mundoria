import * as Sentry from "@sentry/nextjs";

import { runDocumentExpiryChecks } from "@/lib/cleaner/document-expiry";
import { sweepFinancialDocuments } from "@/lib/finance-docs/issue";
import { runCronJob } from "@/lib/cron/record-run";

// The existing schedule also runs the DBS, right-to-work and finance sweeps.
export async function GET(request: Request) {
  return runCronJob(request, "insurance-reminders", async () => {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? new URL(request.url).origin;
    // Right to work and DBS (every 3 years): reminders, expiry, admin emails.
    const documents = await runDocumentExpiryChecks(appUrl).catch((error) => {
      Sentry.captureException(error);
      return null;
    });

    // Daily catch-up for invoices, statements and credit notes.
    const financial = await sweepFinancialDocuments().catch((error) => {
      console.error("[insurance-reminders] financial documents sweep failed", error);
      return null;
    });
    return {
      documents,
      errorCount:
        financial && typeof financial === "object" && "errors" in financial
          ? Array.isArray((financial as { errors?: unknown }).errors)
            ? ((financial as { errors: unknown[] }).errors.length)
            : 0
          : 0,
      financial,
      sent: {},
    };
  });
}
