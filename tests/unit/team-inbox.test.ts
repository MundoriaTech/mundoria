import assert from "node:assert/strict";
import { test } from "node:test";

import { blockedInboxSignal } from "../../lib/email/team-inbox";

const row = (status: string, at: string, error: string | null = null) => ({
  created_at: at,
  error,
  status,
});

test("a team inbox whose latest email was suppressed is flagged urgent", () => {
  const signal = blockedInboxSignal("hello@mundoria.co.uk", [
    row("bounced", "2026-12-09T12:33:00Z", "Not sent: suppression list"),
    row("bounced", "2026-12-09T10:21:00Z"),
    row("delivered", "2026-12-08T09:00:00Z"),
    row("bounced", "2026-12-07T09:00:00Z"),
  ]);
  assert.ok(signal);
  assert.equal(signal.priority, "urgent");
  assert.equal(signal.dedupeKey, "integration_degraded:team_inbox:hello@mundoria.co.uk");
  // Counts only the failures since the last delivered email.
  assert.match(signal.detail ?? "", /2 internal alerts since/);
  assert.match(signal.detail ?? "", /suppression list/);
});

test("a delivered latest email clears the warning", () => {
  assert.equal(
    blockedInboxSignal("hello@mundoria.co.uk", [
      row("delivered", "2026-12-09T14:00:00Z"),
      row("bounced", "2026-12-09T13:00:00Z"),
    ]),
    null,
  );
  assert.equal(blockedInboxSignal("hello@mundoria.co.uk", []), null);
});
