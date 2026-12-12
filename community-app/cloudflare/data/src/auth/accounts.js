// Accounts, sessions, hand-offs, request limits and the code email.
import { sha256Hex } from '../actor.js';
import { randomToken, keyedHash } from './crypto.js';
import { moduleOn } from '../modules.js';
import { HttpError } from '../http.js';
import { handleFromName, nextFreeHandle } from '../rules/profile.js';
import { sendTransactionalEmail } from '../email.js';
import { rehearsalCodeDomain } from '../outbound.js';

export const SESSION_DAYS = 30;
const iso = (msFromNow = 0) => new Date(Date.now() + msFromNow).toISOString();

export function authSecret(env) {
  if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32) throw new HttpError(503, 'sign_in_not_set_up');
  return env.AUTH_SECRET;
}

export function clientIp(request) {
  return request.headers.get('cf-connecting-ip') || 'none'; // Cloudflare's own header; x-forwarded-for can be made up
}

// Records one request and answers whether it was still inside the hourly limit (and the daily one, when given; rows are
// kept for a day). Atomic: one statement.
export async function takeRequest(env, kind, keyHash, perHour, perDay = null) {
  const r = await env.DB.prepare(
    `insert into auth_requests (kind, key_hash, created_at)
     select ?1, ?2, ?3 where (select count(*) from auth_requests where kind = ?1 and key_hash = ?2 and created_at > ?4) < ?5
       and (?6 is null or (select count(*) from auth_requests where kind = ?1 and key_hash = ?2 and created_at > ?7) < ?6)`
  ).bind(kind, keyHash, iso(), iso(-3600e3), perHour, perDay, iso(-86400e3)).run();
  return r.meta.changes === 1;
}

// An address that already belongs to a member who can sign in with it: their profile's email, or the address of an
// emailed-code sign-in linked to them. Demo and AI accounts never count (they can't sign in).
export const MEMBER_EMAIL_SQL = (col) => `(exists (select 1 from profiles p where p.email = ${col} and p.deleted_at is null and p.is_ai = 0 and p.is_demo = 0)
  or exists (select 1 from auth_identities i join profiles p on p.id = i.profile_id where i.provider = 'email' and i.subject = ${col}
             and p.deleted_at is null and p.is_ai = 0 and p.is_demo = 0))`;
export async function isMemberEmail(env, email) {
  return Boolean(await env.DB.prepare(`select ${MEMBER_EMAIL_SQL('?1')} as yes`).bind(email).first('yes'));
}

export async function tidy(env) {
  const dayAgo = iso(-86400e3), now = iso();
  await env.DB.batch([
    env.DB.prepare('delete from auth_requests where created_at < ?1').bind(dayAgo),
    env.DB.prepare('delete from email_codes where created_at < ?1').bind(dayAgo),
    env.DB.prepare('delete from oauth_states where expires_at < ?1').bind(now),
    env.DB.prepare('delete from auth_handoffs where expires_at < ?1').bind(now),
    env.DB.prepare('delete from facebook_pending where expires_at < ?1').bind(now),
    env.DB.prepare('delete from sessions where expires_at < ?1').bind(now),
  ]);
}

/** private.handle_new_user: the name (or the first part of the email), a handle made from it, settings, and the Lounge. */
export async function newAccountStatements(env, profileId, email, name) {
  const displayName = ((name || '').trim() || email.split('@')[0] || 'Member').slice(0, 80);
  const words = displayName.replace(/\s+/g, ' ');
  const first = words.split(' ')[0];
  const last = words.slice(first.length + 1);
  const handle = await nextFreeHandle(env, handleFromName(first, last));
  return [
    env.DB.prepare('insert into profiles (id, email, display_name, handle) values (?1, ?2, ?3, ?4)').bind(profileId, email, displayName, handle),
    env.DB.prepare('insert into account_settings (profile_id) values (?1)').bind(profileId),
    // Everyone is in the Lounge (Joey, 2026-11-11), in the same step as the account itself.
    env.DB.prepare("insert or ignore into space_members (space_id, profile_id) select id, ?1 from spaces where kind = 'lounge'").bind(profileId),
  ];
}

// Finds the member for a proven email (a correct code, or Google saying the email is verified), or makes one.
// Linking by email is safe only because both ways prove the person owns that address.
// matchByEmail false (an Apple hidden-email relay address): never joined to an existing account by email.
// Only the Join page makes accounts (mayCreate), so nobody becomes a member without ticking its Terms box. An unknown
// address or Google/Facebook/Apple account signing in from the Sign in page gets 'no_account' and nothing is written.
export async function signInProven(env, { provider, subject, email, name, matchByEmail = true, mayCreate = false }) {
  email = email.toLowerCase();
  const ident = await env.DB.prepare('select profile_id from auth_identities where provider = ?1 and subject = ?2').bind(provider, subject).first();
  let profileId = ident?.profile_id;
  let isNew = false;
  if (!profileId) {
    const existing = await env.DB.prepare('select id from profiles where email = ?1').bind(email).first();
    // Not matched by email, and the address is already an account's: refused, never joined (emails are unique).
    if (existing && !matchByEmail) throw new HttpError(409, 'email_in_use');
    profileId = existing?.id;
    if (!profileId) {
      if (!mayCreate) throw new HttpError(404, 'no_account');
      if (!(await moduleOn(env, 'open_join'))) throw new HttpError(403, 'join_closed');
      profileId = crypto.randomUUID();
      isNew = true;
      await env.DB.batch(await newAccountStatements(env, profileId, email, name));
    }
    // Demo people and AI guides never sign in, whatever address they were given (checked before any link is made).
    await refuseDemoOrAi(env, profileId);
    await env.DB.prepare('insert or ignore into auth_identities (provider, subject, profile_id, email) values (?1, ?2, ?3, ?4)')
      .bind(provider, subject, profileId, email).run();
  }
  // A member the Super Admin put in the trash can't sign in until they're restored.
  const state = await env.DB.prepare('select trashed_at, is_ai, is_demo from profiles where id = ?1').bind(profileId).first();
  if (state?.trashed_at || state?.is_ai === 1 || state?.is_demo === 1) throw new HttpError(403, 'account_paused');
  await env.DB.batch([
    env.DB.prepare('update auth_identities set last_used_at = ?3 where provider = ?1 and subject = ?2').bind(provider, subject, iso()),
    env.DB.prepare(`insert into audit_log (actor_id, area, action, detail) values (?1, 'auth', ?2, ?3)`)
      .bind(profileId, isNew ? 'join' : 'sign_in', JSON.stringify({ provider })),
  ]);
  return { profileId, isNew };
}

async function refuseDemoOrAi(env, profileId) {
  const p = await env.DB.prepare('select is_ai, is_demo from profiles where id = ?1').bind(profileId).first();
  if (p && (p.is_ai === 1 || p.is_demo === 1)) throw new HttpError(403, 'account_paused');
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
// Join's Google, Facebook and Apple buttons start with "join=1" in the address to come back to (the app adds it only once
// Join's Terms box is ticked). Only then may a sign-in with an unknown account make one.
export function joinIntent(redirectTo) {
  try { return new URL(redirectTo).searchParams.get('join') === '1'; } catch { return false; }
}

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
  // Rehearsal only (OUTBOUND off and REHEARSAL_SIGNIN_CODE_DOMAIN set, src/outbound.js): a synthetic tester's code is
  // written to the Worker log instead of emailed. Any other address gets nothing (no sender: "email_not_set_up").
  const synthetic = rehearsalCodeDomain(env);
  if (synthetic && String(email).toLowerCase().endsWith('@' + synthetic)) {
    console.log(`rehearsal-sign-in-code ${JSON.stringify({ email: String(email).toLowerCase(), code })}`);
    return;
  }
  // Brevo first; then the fallbacks listed in EMAIL_FALLBACK (src/email.js).
  const r = await sendTransactionalEmail(env, {
    kind: 'sign-in-code',
    to: { email },
    subject: `${code} is your Indie Film Collective sign-in code`,
    text: `Your sign-in code is ${code}\n\nIt works for 10 minutes. If you didn't ask for it, you can ignore this email.`,
    html: `<p>Your sign-in code is</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p>` +
      `<p>It works for 10 minutes. If you didn't ask for it, you can ignore this email.</p>`,
    tags: ['sign-in-code'],
  });
  if (r.outcome === 'not_configured') throw new HttpError(503, 'email_not_set_up');
  if (r.outcome !== 'sent') throw new HttpError(502, 'email_failed');
}
