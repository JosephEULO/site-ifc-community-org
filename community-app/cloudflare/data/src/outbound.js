// The rehearsal guard (DEV-PROD-001 Phase 2). A rehearsal Worker runs against a copy of real member data, so it must
// never email, push to or call out on behalf of a real member. With OUTBOUND = "off", every request and every scheduled
// run sees an environment without any sending credential, whatever keys someone later adds in the dashboard:
//   - email: Brevo and Resend keys, the Brevo sender address and the Cloudflare EMAIL binding (sign-in codes, invites,
//     notices, the newsletter and its confirm emails all fail closed as "not set up" and stay queued);
//   - push: the OneSignal keys;
//   - AI providers and Workers AI: member content (posts, guide chats, translations) is never sent out;
//   - payments: the Stripe keys.
// Sign-in (Google, Facebook, Apple, passkeys) and the media Worker are not outbound sends and keep working.
// The one exception is REHEARSAL_SIGNIN_CODE_DOMAIN (accounts.js): a sign-in code for an address on that synthetic
// domain is written to the Worker log instead of being emailed. Nothing else changes. Production never sets OUTBOUND,
// so for it this file returns the environment untouched; staging (the release test site since 2026-12-14) always sets
// it "off", with the synthetic domain staging.test (test/staging-config.test.mjs).

export const OUTBOUND_KEYS = Object.freeze([
  // Email
  'BREVO_API_KEY', 'BREVO_SENDER_EMAIL', 'BREVO_SENDER_NAME', 'RESEND_API_KEY', 'EMAIL_FROM', 'EMAIL_REPLY_TO', 'EMAIL',
  // Push
  'ONESIGNAL_API_KEY', 'ONESIGNAL_APP_ID',
  // AI providers (guides, the free-AI failover, translation)
  'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'COHERE_API_KEY',
  'DASHSCOPE_API_KEY', 'NVIDIA_API_KEY', 'REGOLO_API_KEY', 'SCW_SECRET_KEY', 'CLOUDFLARE_AI_TOKEN', 'AI',
  // Payments
  'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET',
]);

/** True when this Worker must send nothing (OUTBOUND = "off"). */
export function outboundOff(env) {
  return String(env?.OUTBOUND ?? '').trim().toLowerCase() === 'off';
}

/** The environment handlers see: unchanged, or (OUTBOUND off) a copy without any sending credential. */
export function guardOutbound(env) {
  if (!outboundOff(env)) return env;
  const out = { ...env };
  for (const k of OUTBOUND_KEYS) delete out[k];
  return Object.freeze(out);
}

/** The synthetic domain whose sign-in codes go to the log, or null. Only with OUTBOUND off; never in production. */
export function rehearsalCodeDomain(env) {
  const d = String(env?.REHEARSAL_SIGNIN_CODE_DOMAIN ?? '').trim().toLowerCase();
  return outboundOff(env) && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) ? d : null;
}
