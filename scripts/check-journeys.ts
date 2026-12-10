/**
 * Check the signed-out journeys against a running site and exit 1 on failure.
 *   npm run check:journeys -- https://www.mundoria.co.uk
 */
import { checkSignedOutJourneys } from "../lib/health/signed-out-journeys";

const base = process.argv[2] || process.env.JOURNEY_BASE_URL || "https://www.mundoria.co.uk";

checkSignedOutJourneys(base).then(({ failures, results }) => {
  for (const result of results) {
    console.log(`${result.ok ? "✓" : "✗"} ${result.title}${result.ok ? "" : `\n    ${result.problem}`}`);
  }
  console.log(`\n${results.length - failures.length}/${results.length} signed-out journeys OK on ${base}`);
  process.exit(failures.length ? 1 : 0);
});
