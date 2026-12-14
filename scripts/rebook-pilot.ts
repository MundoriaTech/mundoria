import { writeFile } from "node:fs/promises";

import { renderEmailTemplate } from "@/lib/email/templates";
import { listRebookPilotCandidates, rebookPilotApproval, rebookPilotUrl } from "@/lib/outreach/rebook-pilot";

const sampleBooking = "00000000-0000-4000-8000-000000000023";
const isBookingId = (value: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

function csvCell(value: string) {
  if (/^[\s=+@-]|[\u0000-\u001f]/.test(value)) {
    throw new Error("A pilot contact field cannot safely be exported to CSV");
  }
  return `"${value.replaceAll('"', '""')}"`;
}

async function main() {
  const [mode, output, ...requestedBookings] = process.argv.slice(2);
  if (mode === "--preview" && output) {
    const preview = renderEmailTemplate("outreach.message", {
      actionLabel: "Request Maya again",
      actionUrl: rebookPilotUrl(sampleBooking),
      body: "If you’d like Maya back for your next clean, you can request them when you book, subject to their availability. It’s one less introduction to make.",
      firstName: "Alex",
      preview: "A familiar face for your next clean.",
      subject: "Would you like Maya back?",
      unsubscribeUrl: "https://www.mundoria.co.uk/unsubscribe",
    });
    await writeFile(output, preview.html, { flag: "wx", mode: 0o600 });
    console.log("Wrote a synthetic preview for Alex and Maya.");
    return;
  }
  if (mode === "--count") {
    console.log((await listRebookPilotCandidates()).length + " candidates meet the app’s eligibility rules today.");
    return;
  }
  const bookingIds = Array.from(new Set(requestedBookings.map((id) => id.toLowerCase())));
  if (mode !== "--export-approved" || !output || !bookingIds.length || bookingIds.length > 25 || !bookingIds.every(isBookingId)) {
    throw new Error("Use --preview OUTPUT.html, --count, or --export-approved OUTPUT.csv BOOKING_ID [... up to 25] after approval");
  }

  const candidates = await Promise.all(bookingIds.map(async (id) => (await listRebookPilotCandidates(id))[0]));
  if (!candidates.every((candidate) => candidate !== undefined) ||
    new Set(candidates.map((candidate) => candidate.customer_id)).size !== candidates.length) {
    throw new Error("One or more approved bookings are no longer eligible, or the list repeats a customer");
  }
  const csv = [
    ["Contact Email", "Rebook Customer First Name", "Rebook Cleaner First Name", "Rebook URL"],
    ...candidates.map((candidate) => [
      candidate.email, candidate.customer_first_name, candidate.cleaner_first_name, rebookPilotUrl(candidate.booking_id),
    ]),
  ].map((row) => row.map(csvCell).join(",")).join("\n");
  await writeFile(output, csv + "\n", { flag: "wx", mode: 0o600 });
  console.log("REBOOK_PILOT_APPROVED_BOOKINGS=" + candidates.map(rebookPilotApproval).join(","));
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Couldn’t prepare the rebook pilot");
  process.exitCode = 1;
});
