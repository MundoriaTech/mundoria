# AI calls: Mundoria Voice

The lead automation's phone calls run on **Mundoria Voice**, Mundoria's
self-hosted voice agent server (repo `mundoria-technologies/mundoria-voice`,
built on Dograh). It replaced Vapi in November 2026. Hosting it is covered by
that repo's `docs-mundoria/deploy-playbook.md`; this page is the website side.

```
lead automation / Leads page "Call now"
  └─ lib/outreach/calls.ts startLeadCall()
       └─ POST {MUNDORIA_VOICE_URL}/api/v1/public/agent/workflow/{AGENT_UUID}
            phone_number + initial_context  ─────▶  Mundoria Voice ─ Twilio ─▶ lead
                                                        │ run ends (answered or not)
  /api/webhooks/voice  ◀── Webhook node (Bearer) ───────┘
       └─ handleVoiceCallEnded(): outreach_calls row, lead timeline, follow-ups,
          Zoho Sales lead note + stage, admin › Voice
```

## 1. Website settings (Vercel, Production)

| Variable | Value |
| --- | --- |
| `MUNDORIA_VOICE_URL` | `https://voice.mundoria.co.uk` (no trailing slash) |
| `MUNDORIA_VOICE_API_KEY` | Mundoria Voice → Developer portal (API keys) → create key "Mundoria website". Shown once |
| `MUNDORIA_VOICE_AGENT_UUID` | The lead-call agent → Settings → **Agent UUID** |
| `MUNDORIA_VOICE_WEBHOOK_SECRET` | A new random token (`openssl rand -hex 32`); the same value goes in the agent's Webhook credential (section 3) |
| `MUNDORIA_VOICE_TELEPHONY_CONFIG_ID` | Optional. Only if there is more than one telephony configuration: its id from the Telephony page |
| `MUNDORIA_VOICE_FROM_NUMBER_ID` | Optional. A specific caller ID within that configuration (its number id) |

Remove the old `VAPI_API_KEY`, `VAPI_ASSISTANT_ID`, `VAPI_PHONE_NUMBER_ID` and
`VAPI_WEBHOOK_SECRET`. Redeploy.

Calls still obey the outreach rules: `OUTREACH_ENABLED` for automatic calls,
call consent, quiet hours (08:00 to 20:00 UK) and at most 2 calls per lead.
"Call now" on a lead and the test call in admin › Voice work with automation
off.

## 2. The lead-call agent (in Mundoria Voice)

Create one outbound agent, "Lead call". The website passes these values as the
run's `initial_context`. In agent prompts write them by name (`{{first_name}}`);
in the Webhook payload they are `{{initial_context.first_name}}`:

| Name | Meaning |
| --- | --- |
| `first_name` | Lead's first name, or "there" |
| `purpose` | Why we're calling (journey step, or "Manual call by …") |
| `source` | Form or page they came from |
| `booking_url` | Booking link to offer |
| `offer_eligible` | "yes" when they came from the book-2-get-1-free offer |
| `percent_offer` | "yes" when they came from the Meta 20% page |
| `lead_id`, `call_row_id` | Mundoria ids; only echoed back in the webhook |

**First message:** "Hi {{first_name}}, this is Mundoria's
automated assistant calling about your cleaning enquiry. Is now a good time for
a quick chat?"

**Prompt:** the assistant prompt in `docs/lead-automation-playbook.md` (Part 2,
section 5), with the variables renamed to `{{first_name}}`, `{{source}}`,
`{{purpose}}`, `{{booking_url}}`, `{{offer_eligible}}` and `{{percent_offer}}`.
Add the same names under Settings → Context Variables with sample values so
editor test calls read naturally.

**Transfer call tool:** destination is the on-call number
(`OUTREACH_ONCALL_PHONE`), so the caller can be passed to a person.

**Variables to extract** (the agent node → **Enable Variable Extraction**):

| Name | Description |
| --- | --- |
| `call_summary` | Two or three sentences: what they need and what was agreed |
| `callback_time` | When they want the team to call, in their words |
| `notes` | Anything the team needs to know |

**Call disposition** (Settings → General → "Extract call disposition at the
end of the call"). Replace the starter outcomes with exactly these codes:

| Code | Use when |
| --- | --- |
| `wants_to_book` | They want to book a clean |
| `booking_link_requested` | They asked for the booking link to book later |
| `callback_requested` | They want a person from the team to call them |
| `question_for_team` | They asked something only the team can answer |
| `not_interested` | They declined |
| `do_not_contact` | They asked not to be contacted again |
| `voicemail` | It went to voicemail or an answering machine |
| `no_conversation` | Nobody spoke, or the call dropped before any conversation |

What the website does with each: `wants_to_book` / `booking_link_requested`
text and email the booking link; `callback_requested` / `question_for_team`
flag the lead "Needs a person" and alert staff; `not_interested` marks the lead
lost and stops follow-ups; `do_not_contact` opts them out of everything. Every
outcome is noted on the person's Zoho Sales lead.

**Voicemail:** keep it short: "Hi, it's Mundoria returning your request. We'll
text you a booking link. Thanks!" **Recording:** on (the privacy notice covers
it). Keep the call under about 4 minutes.

## 3. The Webhook node

Add a **Webhook** node to the agent:

- **URL:** `https://www.mundoria.co.uk/api/webhooks/voice`, method `POST`
- **Credential:** type `BEARER_TOKEN`, token = `MUNDORIA_VOICE_WEBHOOK_SECRET`
- **Payload template:**

```json
{
  "event": "call_ended",
  "run_id": "{{workflow_run_id}}",
  "call_row_id": "{{initial_context.call_row_id}}",
  "lead_id": "{{initial_context.lead_id}}",
  "call_status": "{{gathered_context.call_status}}",
  "disposition": "{{gathered_context.call_disposition}}",
  "summary": "{{gathered_context.call_summary}}",
  "callback_time": "{{gathered_context.callback_time}}",
  "notes": "{{gathered_context.notes}}",
  "duration": "{{cost_info.call_duration_seconds}}",
  "call_time": "{{call_time}}",
  "recording_url": "{{recording_url}}",
  "transcript_url": "{{transcript_url}}"
}
```

If a result never arrives (voice server down, webhook missing), the
`run-outreach` cron looks the run up on the voice server 20 minutes after the
call started and records it the same way; a call with no run id, or no result
after 2 hours, is marked failed with the reason. The webhook and this check can
overlap safely: only the first marks the call ended and sends follow-ups.

Publish the agent. Mundoria Voice sends this when every run ends, including
calls nobody answered (`call_status` / `disposition` then say `no-answer`,
`busy` or `failed`), and retries on errors up to 5 times. The website fetches
the transcript text from `transcript_url` (only from `MUNDORIA_VOICE_URL`'s
host) and stores it with the call.

## 4. Check it end to end

1. Admin › **Voice**: the chips say Connected, Server up and Call results.
2. **Test the agent** → your mobile → it rings, and you hear the first message
   with your first name. (Test calls aren't saved against a lead.)
3. Add yourself as a lead (Leads › Add lead, phone call, tick call consent),
   open it and press **Call now**. Answer, ask for the booking link, hang up.
4. Within a minute: admin › Voice shows the call with its outcome, recording
   and transcript; the lead's timeline shows "AI call ended: booking link
   requested"; you receive the booking-link text and email; the Zoho Sales
   lead (if you have one) has an "AI call" note.
5. Call again and don't answer: the call shows "No answer".

## 5. When something looks wrong

| You see | Check |
| --- | --- |
| "Connected: off" | All three of `MUNDORIA_VOICE_URL`, `_API_KEY`, `_AGENT_UUID` set in Vercel and redeployed |
| "Server: off" | The voice server is down or the URL is wrong: `https://voice.mundoria.co.uk/api/v1/health` should answer |
| Test call: "didn't start the call" | The message is the voice server's: API key archived, wrong Agent UUID, no telephony configuration, or Twilio rejected the number |
| Calls start but stay "In progress" | The agent has no Webhook node, isn't published, or the token differs from `MUNDORIA_VOICE_WEBHOOK_SECRET` (the voice server's webhook log shows 401) |
| Outcome always "Spoke (no outcome)" | Call disposition extraction isn't enabled, or the codes don't match section 2 |
| No transcript | `transcript_url` missing from the payload template, or `MUNDORIA_VOICE_URL` uses a different host than the links |

## Code

- Client: `lib/outreach/voice.ts` (start a run, webhook auth, transcript, health)
- Calls and outcomes: `lib/outreach/calls.ts` (`startLeadCall`, `handleVoiceCallEnded`)
- Webhook: `app/api/webhooks/voice/route.ts`
- Admin: `app/(admin)/admin/voice/page.tsx`, test call `app/api/admin/voice/test-call/route.ts`
