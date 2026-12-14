/**
 * Dry run of the scheduled lifecycle emails: who would get what right now.
 * Reads only; never sends, claims or alerts.
 *   npx tsx scripts/lifecycle-preview.ts            # list recipients
 *   npx tsx scripts/lifecycle-preview.ts --render D # also write sample HTML to D/
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { LIFECYCLE_EMAILS, lifecycleCopy } from "@/lib/email/lifecycle-library";
import { runLifecycleSchedule } from "@/lib/email/lifecycle-schedule";
import { renderEmailTemplate } from "@/lib/email/templates";

const SCHEDULED = ["customer.19", "customer.21", "customer.22", "customer.24", "cleaner.03", "cleaner.04", "cleaner.05", "cleaner.11", "cleaner.22", "cleaner.24"];
const mask = (email: string) => email.replace(/^(.).*(@.*)$/, "$1***$2");

(async () => {
  const result = await runLifecycleSchedule({ dryRun: true });
  console.log(`Would send now (${result.planned.length}):`);
  for (const item of result.planned) console.log(`  ${item.id.padEnd(18)} ${item.to === "admins" ? "admins" : mask(item.to)}`);
  console.log("Held back:", result.skipped);
  const dir = process.argv[process.argv.indexOf("--render") + 1];
  if (process.argv.includes("--render") && dir) {
    mkdirSync(dir, { recursive: true });
    for (const id of SCHEDULED) {
      const item = LIFECYCLE_EMAILS.find((m) => m.id === id)!;
      const values = Object.fromEntries(Array.from((item.subject + item.body).matchAll(/\{\{([a-z_]+)\}\}/g), (m) => [m[1], `[${m[1]}]`]));
      const copy = lifecycleCopy(id, values, "https://www.mundoria.co.uk/dashboard");
      const html = renderEmailTemplate("outreach.message", { ...copy, audience: id.startsWith("cleaner") ? "cleaner" : "customer", firstName: "Sam", preview: item.preview }).html;
      writeFileSync(join(dir, `${id}.html`), html);
    }
    console.log(`Samples written to ${dir}`);
  }
})();
