type Env = Readonly<Record<string, string | undefined>>;

/** Never put a brand name into the voice or lead follow-up number. */
export function transactionalSmsSender(env: Env = process.env) {
  const service = env.TWILIO_SMS_MESSAGING_SERVICE_SID?.trim();
  if (service) return /^MG[0-9a-fA-F]{32}$/.test(service) ? { messagingServiceSid: service } : null;
  const sender = env.TWILIO_SMS_FROM?.trim() || env.TWILIO_PHONE_NUMBER?.trim();
  if (!sender) return null;
  if (/^\+[1-9]\d{6,14}$/.test(sender) || (/^[A-Za-z0-9 ]{1,11}$/.test(sender) && /[A-Za-z]/.test(sender))) {
    return { from: sender };
  }
  return null;
}

export function transactionalSmsConfigured(env: Env = process.env) {
  return Boolean(env.TWILIO_ACCOUNT_SID?.trim() && env.TWILIO_AUTH_TOKEN?.trim() && transactionalSmsSender(env));
}

/** Only the customer channel uses the branded sender. Preview builds must stay silent. */
export function bookingSmsConfig(env: Env = process.env) {
  if (env.TWILIO_CUSTOMER_SMS_ENABLED !== "true" || env.NODE_ENV !== "production" ||
      (env.VERCEL_ENV && env.VERCEL_ENV !== "production")) return null;
  const accountSid = env.TWILIO_ACCOUNT_SID?.trim() ?? "";
  const keySid = env.TWILIO_SMS_API_KEY_SID?.trim() ?? "";
  const secret = env.TWILIO_SMS_API_KEY_SECRET?.trim();
  if (!/^AC[0-9a-fA-F]{32}$/.test(accountSid) || !/^SK[0-9a-fA-F]{32}$/.test(keySid) || !secret) return null;
  if (env.TWILIO_SMS_FROM?.trim() !== "Mundoria") return null;
  const sender = transactionalSmsSender(env);
  // With a Messaging Service, pin the specific brand in its sender pool too.
  if (!sender) return null;
  return { accountSid, keySid, secret, sender: { ...sender, from: "Mundoria" } };
}
