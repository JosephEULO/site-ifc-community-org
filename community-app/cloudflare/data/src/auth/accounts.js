// Accounts, sessions, hand-offs, request limits and the code email.
import { sha256Hex } from '../actor.js';
import { randomToken, keyedHash } from './crypto.js';
import { moduleOn } from '../modules.js';
import { HttpError } from '../http.js';

export const SESSION_DAYS = 30;
const iso = (msFromNow = 0) => new Date(Date.now() + msFromNow).toISOString();

export function authSecret(env) {
  if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32) throw new HttpError(503, 'sign_in_not_set_up');
  return env.AUTH_SECRET;
}

export function clientIp(request) {
  return request.headers.get('cf-connecting-ip') || 'none'; // Cloudflare's own header; x-forwarded-for can be made up
}

// Records one request and answers whether it was still inside the hourly limit. Atomic: one statement.
export async function takeRequest(env, kind, keyHash, perHour) {
  const r = await env.DB.prepare(
    `insert into auth_requests (kind, key_hash, created_at)
     select ?1, ?2, ?3 where (select count(*) from auth_requests where kind = ?1 and key_hash = ?2 and created_at > ?4) < ?5`
  ).bind(kind, keyHash, iso(), iso(-3600e3), perHour).run();
  return r.meta.changes === 1;
}

export async function tidy(env) {
  const dayAgo = iso(-86400e3), now = iso();
  await env.DB.batch([
    env.DB.prepare('delete from auth_requests where created_at < ?1').bind(dayAgo),
    env.DB.prepare('delete from email_codes where created_at < ?1').bind(dayAgo),
    env.DB.prepare('delete from oauth_states where expires_at < ?1').bind(now),
    env.DB.prepare('delete from auth_handoffs where expires_at < ?1').bind(now),
    env.DB.prepare('delete from sessions where expires_at < ?1').bind(now),
  ]);
}

// Handles follow the community's rule: 3 to 30 characters, lowercase letters and digits joined by single hyphens.
export function handleBase(name) {
  const h = String(name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24).replace(/-+$/, '');
  return h.length >= 3 ? h : (h + '-member').replace(/^-/, '');
}

async function freeHandle(env, name) {
  const base = handleBase(name);
  for (let i = 0; i < 6; i++) {
    const h = i === 0 ? base : `${base}-${Math.floor(1000 + Math.random() * 9000)}`;
    const taken = await env.DB.prepare('select 1 from profiles where handle = ?1').bind(h).first();
    if (!taken) return h;
  }
  return `${base}-${crypto.randomUUID().slice(0, 4)}`;
}

const nameFromEmail = (email) => email.split('@')[0].replace(/[._+-]+/g, ' ').trim().slice(0, 80) || 'New member';

// Finds the member for a proven email (a correct code, or Google saying the email is verified), or makes one.
// Linking by email is safe only because both ways prove the person owns that address.
export async function signInProven(env, { provider, subject, email, name }) {
  email = email.toLowerCase();
  const ident = await env.DB.prepare('select profile_id from auth_identities where provider = ?1 and subject = ?2').bind(provider, subject).first();
  let profileId = ident?.profile_id;
  let isNew = false;
  if (!profileId) {
    const existing = await env.DB.prepare('select id from profiles where email = ?1').bind(email).first();
    profileId = existing?.id;
    if (!profileId) {
      if (!(await moduleOn(env, 'open_join'))) throw new HttpError(403, 'join_closed');
      profileId = crypto.randomUUID();
      isNew = true;
      const displayName = (name || '').trim().slice(0, 80) || nameFromEmail(email);
      await env.DB.prepare('insert into profiles (id, email, display_name, handle) values (?1, ?2, ?3, ?4)')
        .bind(profileId, email, displayName, await freeHandle(env, displayName)).run();
    }
    await env.DB.prepare('insert or ignore into auth_identities (provider, subject, profile_id, email) values (?1, ?2, ?3, ?4)')
      .bind(provider, subject, profileId, email).run();
  }
  await env.DB.batch([
    env.DB.prepare('update auth_identities set last_used_at = ?3 where provider = ?1 and subject = ?2').bind(provider, subject, iso()),
    env.DB.prepare(`insert into audit_log (actor_id, area, action, detail) values (?1, 'auth', ?2, ?3)`)
      .bind(profileId, isNew ? 'join' : 'sign_in', JSON.stringify({ provider })),
  ]);
  return { profileId, isNew };
}

export async function createSession(env, profileId) {
  const token = randomToken(32);
  const expiresAt = iso(SESSION_DAYS * 86400e3);
  await env.DB.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)')
    .bind(await sha256Hex(token), profileId, expiresAt).run();
  return { token, expiresAt };
}

export async function createHandoff(env, profileId, isNew) {
  const code = randomToken(32);
  await env.DB.prepare('insert into auth_handoffs (code_hash, profile_id, is_new, expires_at) values (?1, ?2, ?3, ?4)')
    .bind(await keyedHash(authSecret(env), 'handoff', code), profileId, isNew ? 1 : 0, iso(120e3)).run();
  return code;
}

// Only addresses on the app's own sites may receive a hand-off.
export function allowedRedirect(env, value) {
  try {
    const u = new URL(value);
    const origins = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!origins.includes(u.origin) || u.username || u.password) return null;
    u.hash = '';
    return u.toString();
  } catch { return null; }
}

export async function sendCodeEmail(env, email, code) {
  if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) throw new HttpError(503, 'email_not_set_up');
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: env.BREVO_SENDER_EMAIL, name: env.BREVO_SENDER_NAME || 'Indie Film Collective' },
      to: [{ email }],
      subject: `${code} is your Indie Film Collective sign-in code`,
      textContent: `Your sign-in code is ${code}\n\nIt works for 10 minutes. If you didn't ask for it, you can ignore this email.`,
      htmlContent: `<p>Your sign-in code is</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p>` +
        `<p>It works for 10 minutes. If you didn't ask for it, you can ignore this email.</p>`,
      tags: ['sign-in-code'],
    }),
  });
  if (!res.ok) throw new HttpError(502, 'email_failed');
}
