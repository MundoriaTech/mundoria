/** Transactional SMS sender settings. Never modify the voice phone number. */
export function transactionalSmsSender(env: NodeJS.ProcessEnv = process.env): { messagingServiceSid: string } | { from: string } | null {
  const service = env.TWILIO_SMS_MESSAGING_SERVICE_SID?.trim();
  if (service) return /^MG[0-9a-f]{32}$/i.test(service) ? { messagingServiceSid: service } : null;
  const sender = env.TWILIO_SMS_FROM?.trim() || env.TWILIO_PHONE_NUMBER?.trim();
  if (!sender) return null;
  if (/^\+[1-9]\d{6,14}$/.test(sender) || (/^[A-Za-z0-9 ]{1,11}$/.test(sender) && /[A-Za-z]/.test(sender))) return { from: sender };
  return null;
}

export function transactionalSmsConfigured(env: NodeJS.ProcessEnv = process.env) {
  return Boolean(env.TWILIO_ACCOUNT_SID?.trim() && env.TWILIO_AUTH_TOKEN?.trim() && transactionalSmsSender(env));
}
