"use client";

import { Loader2, PhoneOutgoing } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SimpleSelect } from "@/components/ui/select";

const SCENARIOS = [
  { label: "Callback request", value: "callback" },
  { label: "Free-hour offer lead", value: "free_hour" },
  { label: "Meta 20% lead", value: "percent_offer" },
];

/** Ring a staff phone from the lead-call agent, to hear it before leads do. */
export function VoiceTestCall({ disabled }: { disabled: boolean }) {
  const [phone, setPhone] = useState("");
  const [scenario, setScenario] = useState("callback");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function call() {
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch("/api/admin/voice/test-call", {
        body: JSON.stringify({ phone, scenario }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string; runId?: string };
      setResult(
        response.ok
          ? { ok: true, text: `Calling now (run ${body.runId}). Your phone should ring in a few seconds.` }
          : { ok: false, text: body.error ?? "The call didn't start." },
      );
    } catch {
      setResult({ ok: false, text: "Couldn't reach the server. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-[12rem] flex-1 space-y-1 text-sm">
          <span className="font-medium text-[#1c133b]">Your phone</span>
          <Input
            autoComplete="tel"
            inputMode="tel"
            onChange={(event) => setPhone(event.target.value)}
            placeholder="07700 900123"
            value={phone}
          />
        </label>
        <div className="min-w-[12rem] space-y-1 text-sm">
          <span className="font-medium text-[#1c133b]">Pretend to be</span>
          <SimpleSelect aria-label="Test scenario" onChange={setScenario} options={SCENARIOS} value={scenario} />
        </div>
        <Button disabled={disabled || busy || phone.trim().length < 7} onClick={call} type="button">
          {busy ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <PhoneOutgoing aria-hidden className="h-4 w-4" />}
          Call me
        </Button>
      </div>
      {result ? (
        <p className={result.ok ? "text-sm text-emerald-700" : "text-sm text-[#b4532a]"} role="status">
          {result.text}
        </p>
      ) : null}
    </div>
  );
}
