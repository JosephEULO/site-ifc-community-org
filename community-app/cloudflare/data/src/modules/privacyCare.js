// Privacy care (PRIV-001): the parts of looking after members' information that reach past this database. Each has its own
// switch under Privacy care, all off to start; off, or before migration 0490 runs, every function here answers as if it
// weren't there and nothing changes.
//   erase_everywhere      Deleting an account also clears the website's database, Brevo, OneSignal and the member's uploads.
//   data_time_limits      Sign-ups who never joined, contact messages and staff audit lines go after a set time.
//   full_data_copy        A member's download holds everything we keep about them.
//   newsletter_ask_first  The newsletter goes only to members who chose it.
//   union_status_consent  Union status is kept only with the member's own yes.
//   removal_record        A removed member's address, scrambled, with the reason and date, for two years. Never blocks anyone.
//
// FRONT_DB (the website's database) can't be bound read only (frontSiteSync.js). Its only writes from here are the fixed
// statements in FRONT_SQL; anything else is refused.
import { kitModuleOn } from '../entitlements.js';
import { json, nowIso } from '../http.js';
import { oneSignalConfig } from '../oneSignal.js';
import { brevoKey } from '../email.js';
import { PHOTO_KEY } from './frontDoorV2.js';
import { frontRead } from './frontSiteSync.js';
import { mediaPrefixes } from './memberActions.js';

const DAY = 86400e3;
const lower = (v) => String(v ?? '').trim().toLowerCase();
const ago = (ms, now = Date.now()) => new Date(now - ms).toISOString();
const parse = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s ?? null; } catch { return null; } };
const hasTable = async (db, table) => Boolean(await db.prepare("select 1 as ok from sqlite_master where type = 'table' and name = ?1").bind(table).first());

/** How long things are kept while data_time_limits is on (owner, 2026-12-31). */
export const LIMITS = { signupDays: 365, contactDays: 365, auditDays: 1095 };
/** How long a removal record is kept (owner, 2026-12-31: second chances, with proof of change). */
export const REMOVAL_DAYS = 730;

// The website's database ----------------------------------------------------------------------------------------------

/**
 * Every write this file may make to FRONT_DB. ?1 is the address (or a date), ?2 the moment the account was deleted, so a
 * new sign-up made with the same address after that is never touched.
 */
const FRONT_SQL = {
  cards: ['onboarding_signups', 'delete from onboarding_signups where lower(email) = ?1 and julianday(created_at) <= julianday(?2)'],
  newsletter: ['newsletter_subscribers', 'delete from newsletter_subscribers where lower(email) = ?1 and julianday(created_at) <= julianday(?2)'],
  events: ['signup_events', 'delete from signup_events where lower(email) = ?1 and julianday(created_at) <= julianday(?2)'],
  code: ['signup_kindness_code', 'delete from signup_kindness_code where lower(email) = ?1 and julianday(agreed_at) <= julianday(?2)'],
  // A message sent as a concern may be about someone's safety: a person decides about those, not this job.
  messages: ['contact_messages', "delete from contact_messages where lower(email) = ?1 and julianday(created_at) <= julianday(?2) and topic <> 'concern'"],
  oldMessages: ['contact_messages', "delete from contact_messages where julianday(created_at) < julianday(?1) and topic <> 'concern'"],
};
const PERSON = ['cards', 'newsletter', 'events', 'code', 'messages'];

async function frontRun(env, name, ...binds) {
  const entry = Object.hasOwn(FRONT_SQL, name) ? FRONT_SQL[name] : null;
  if (!entry) throw new Error('That write to the website’s database is not allowed.');
  if (!(await hasTable(frontRead(env.FRONT_DB), entry[0]))) return 0;
  return (await env.FRONT_DB.prepare(entry[1]).bind(...binds).run()).meta?.changes ?? 0;
}

/** The website's sign-up photo keys for an address (the column came with its migration 0004). */
async function frontPhotoKeys(env, email, before) {
  const front = frontRead(env.FRONT_DB);
  if (!(await hasTable(front, 'onboarding_signups'))) return [];
  const cols = (await front.prepare("select name from pragma_table_info('onboarding_signups')").all()).results.map((r) => r.name);
  if (!cols.includes('photo_key')) return [];
  return (await front.prepare('select photo_key from onboarding_signups where lower(email) = ?1 and julianday(created_at) <= julianday(?2) and photo_key is not null').bind(email, before).all())
    .results.map((r) => r.photo_key);
}

/** A sign-up photo in MEDIA goes; a failure throws, so a deletion isn't marked done while its photo is still there. */
async function dropPhoto(env, key) {
  if (env.MEDIA && typeof key === 'string' && PHOTO_KEY.test(key)) await env.MEDIA.delete(key);
}

async function clearWebsite(env, email, before) {
  const photos = await frontPhotoKeys(env, email, before);
  if (photos.length && !env.MEDIA) throw new Error('waiting: no media storage here');
  for (const key of photos) await dropPhoto(env, key);
  for (const name of PERSON) await frontRun(env, name, email, before);
}

// Deleting everywhere --------------------------------------------------------------------------------------------------

export const ERASE_JOBS = ['website', 'brevo', 'onesignal', 'uploads'];

/**
 * The statements an account's erase adds to its own batch (operations.js eraseStatements), so the work outside this
 * database is written down in the same all-or-nothing step and can't be forgotten. The address is held in the queue only
 * until its job is done, then blanked.
 */
export async function queueErasureStatements(env, id, email) {
  if (!(await kitModuleOn(env, 'erase_everywhere')) || !(await hasTable(env.DB, 'privacy_erasures'))) return [];
  const at = nowIso();
  const mail = lower(email);
  const projects = (await env.DB.prepare('select id from projects where owner_id = ?1').bind(id).all()).results.map((r) => r.id);
  const photos = (await env.DB.prepare('select photo_key from onboarding_signups where (profile_id = ?1 or lower(email) = ?2) and photo_key is not null').bind(id, mail).all())
    .results.map((r) => r.photo_key);
  const add = (job, detail) => env.DB.prepare('insert into privacy_erasures (id, job, detail, created_at, next_try_at) values (?1, ?2, ?3, ?4, ?4)')
    .bind(crypto.randomUUID(), job, JSON.stringify(detail), at);
  return [
    add('website', { email: mail }),
    add('brevo', { email: mail }),
    add('onesignal', { id }),
    add('uploads', { id, projects, photos }),
    // The community's copy of the sign-up card, also when it was never tied to the account.
    env.DB.prepare('delete from onboarding_signups where lower(email) = ?1').bind(mail),
  ];
}

const okOr = async (res, what) => {
  if (res.ok || res.status === 404) return;
  throw new Error(`${what} answered ${res.status}`);
};

const RUN = {
  website: async (env, d, row) => {
    if (!env.FRONT_DB) throw new Error('waiting: the website’s database isn’t connected here');
    await clearWebsite(env, d.email, row.created_at);
  },
  brevo: async (env, d) => {
    // Someone who joined again with the same address since then needs their emails: theirs now, so it stays.
    if (await env.DB.prepare('select 1 as ok from profiles where lower(email) = ?1 and deleted_at is null').bind(d.email).first()) return;
    const key = brevoKey(env);
    if (!key) throw new Error('waiting: no Brevo key here');
    const headers = { 'api-key': key, accept: 'application/json' };
    const who = encodeURIComponent(d.email);
    await okOr(await fetch(`https://api.brevo.com/v3/contacts/${who}?identifierType=email_id`, { method: 'DELETE', headers }), 'Brevo contacts');
    await okOr(await fetch(`https://api.brevo.com/v3/smtp/log/${who}`, { method: 'DELETE', headers }), 'Brevo email log');
  },
  onesignal: async (env, d) => {
    const cfg = oneSignalConfig(env);
    if (!cfg) throw new Error('waiting: no OneSignal keys here');
    await okOr(await fetch(`https://api.onesignal.com/apps/${encodeURIComponent(cfg.appId)}/users/by/external_id/${encodeURIComponent(d.id)}`,
      { method: 'DELETE', headers: { Authorization: `Key ${cfg.apiKey}`, accept: 'application/json' } }), 'OneSignal');
  },
  uploads: async (env, d) => {
    if (!env.MEDIA) throw new Error('waiting: no media storage here');
    for (const prefix of mediaPrefixes(d.id, d.projects ?? [])) {
      let cursor;
      do {
        const page = await env.MEDIA.list({ prefix, cursor, limit: 1000 });
        const keys = page.objects.map((o) => o.key);
        if (keys.length) await env.MEDIA.delete(keys);
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
    }
    for (const key of d.photos ?? []) await dropPhoto(env, key);
  },
};

/** 10 minutes, 20, 40 and so on, up to a day between tries. */
const waitFor = (tries) => Math.min(10 * 60e3 * 2 ** Math.min(tries, 10), DAY);

/**
 * The 10-minute job: does what is due and tries again later when something can't be reached. It never gives up, because a
 * deletion that stays undone has to stay visible (site health). Runs whatever the switch, so work already queued still
 * gets done if the switch goes off. The log carries the job and the count, never an address.
 */
export async function runErasures(env, max = 40) {
  if (!(await hasTable(env.DB, 'privacy_erasures'))) return { done: 0, waiting: 0 };
  const due = (await env.DB.prepare('select * from privacy_erasures where done_at is null and next_try_at <= ?1 order by next_try_at limit ?2').bind(nowIso(), max).all()).results;
  let done = 0;
  for (const row of due) {
    try {
      const run = Object.hasOwn(RUN, row.job) ? RUN[row.job] : null;
      if (!run) throw new Error('unknown job');
      await run(env, parse(row.detail) ?? {}, row);
      await env.DB.prepare('update privacy_erasures set done_at = ?2, detail = null, error = null where id = ?1').bind(row.id, nowIso()).run();
      done += 1;
    } catch (e) {
      const tries = Number(row.tries) + 1;
      // Only our own words are kept: a network error's text could carry the address in its link.
      const said = String(e?.message ?? '');
      const error = /^(waiting: |unknown job|(Brevo contacts|Brevo email log|OneSignal) answered \d+$)/.test(said) ? said.slice(0, 200) : `couldn't finish (${e?.name ?? 'Error'})`;
      await env.DB.prepare('update privacy_erasures set tries = ?2, next_try_at = ?3, error = ?4 where id = ?1')
        .bind(row.id, tries, new Date(Date.now() + waitFor(tries)).toISOString(), error).run();
      console.error('erase everywhere: will try again', { job: row.job, tries });
    }
  }
  await env.DB.prepare('delete from privacy_erasures where done_at < ?1').bind(ago(90 * DAY)).run();
  const waiting = (await env.DB.prepare('select count(*) as n from privacy_erasures where done_at is null').first())?.n ?? 0;
  return { done, waiting };
}

/** Site health: deletions still not finished after a day, or null when there are none (or no table yet). */
export async function erasuresStuck(env) {
  if (!(await hasTable(env.DB, 'privacy_erasures'))) return 0;
  return (await env.DB.prepare('select count(*) as n from privacy_erasures where done_at is null and created_at < ?1').bind(ago(DAY)).first())?.n ?? 0;
}

// Time limits ----------------------------------------------------------------------------------------------------------

/** The upkeep's settings row with the staff log's limit filled in, unless the Super Admin already set one. */
export async function withTimeLimits(env, r) {
  if (r.audit_days !== null && r.audit_days !== undefined) return r;
  return (await kitModuleOn(env, 'data_time_limits')) ? { ...r, audit_days: LIMITS.auditDays } : r;
}

/** The daily job: sign-ups who never joined, and contact messages, once they are past their limit. Counts only. */
export async function runTimeLimits(env, at = null) {
  if (!(await kitModuleOn(env, 'data_time_limits'))) return { off: true };
  const now = at ? new Date(at).getTime() : Date.now();
  const cut = ago(LIMITS.signupDays * DAY, now);
  // Nobody with an account under the same address: their card goes when their account does.
  const cards = (await env.DB.prepare(`select id, photo_key from onboarding_signups where profile_id is null and status <> 'joined' and created_at < ?1
    and not exists (select 1 from profiles p where lower(p.email) = lower(onboarding_signups.email) and p.deleted_at is null) order by created_at limit 500`).bind(cut).all()).results;
  for (const c of cards) {
    if (c.photo_key) await dropPhoto(env, c.photo_key);
    await env.DB.prepare('delete from onboarding_signups where id = ?1').bind(c.id).run();
  }
  let website = 0; let messages = 0;
  if (env.FRONT_DB) {
    const front = frontRead(env.FRONT_DB);
    if (await hasTable(front, 'onboarding_signups')) {
      const old = (await front.prepare('select distinct lower(email) as email from onboarding_signups where julianday(created_at) < julianday(?1) order by created_at limit 500').bind(cut).all()).results;
      for (const { email } of old) {
        if (await env.DB.prepare('select 1 as ok from profiles where lower(email) = ?1 and deleted_at is null').bind(email).first()) continue;
        for (const key of await frontPhotoKeys(env, email, cut)) await dropPhoto(env, key);
        website += await frontRun(env, 'cards', email, cut);
        await frontRun(env, 'events', email, cut);
        await frontRun(env, 'code', email, cut);
      }
    }
    messages = await frontRun(env, 'oldMessages', ago(LIMITS.contactDays * DAY, now));
  }
  return { signups: cards.length, website, messages };
}

// Union status ---------------------------------------------------------------------------------------------------------

const unionOn = async (env) => (await kitModuleOn(env, 'union_status_consent')) && (await hasTable(env.DB, 'privacy_union_consent'));

/** For the listing form: { ask, agreed }. ask is false while the switch is off. */
export async function unionConsent(env, id) {
  if (!(await unionOn(env))) return { ask: false, agreed: false };
  return { ask: true, agreed: Boolean(await env.DB.prepare('select 1 as ok from privacy_union_consent where profile_id = ?1').bind(id).first()) };
}

/**
 * Saving a listing: { problem } when a union status comes without the member's yes, else { statements } that keep or
 * remove that yes beside the listing. Clearing the status takes the yes away with it.
 */
export async function unionConsentStatements(env, id, status, agreed, now) {
  const c = await unionConsent(env, id);
  if (!c.ask) return { statements: [] };
  if (status == null) return { statements: [env.DB.prepare('delete from privacy_union_consent where profile_id = ?1').bind(id)] };
  if (agreed !== true) return { problem: 'Tick the box to let us keep your union status, or choose Not saying.' };
  return { statements: [env.DB.prepare('insert into privacy_union_consent (profile_id, agreed_at) values (?1, ?2) on conflict (profile_id) do nothing').bind(id, now)] };
}

/** Which of these members agreed to show their union status, or null while the switch is off (show it as before). */
export async function unionAgreed(env, ids) {
  if (!(await unionOn(env))) return null;
  const out = new Set();
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    for (const r of (await env.DB.prepare(`select profile_id from privacy_union_consent where profile_id in (${part.map((_, j) => '?' + (j + 1)).join(', ')})`).bind(...part).all()).results) out.add(r.profile_id);
  }
  return out;
}

// The removal record ---------------------------------------------------------------------------------------------------

/** An address scrambled with the service's own secret: the same address always matches, and it can't be read back. */
async function scrambled(env, email) {
  const secret = typeof env.AUTH_SECRET === 'string' ? env.AUTH_SECRET : '';
  if (secret.length < 16) return null;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('tifc-removal:' + lower(email)));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Beside a staff removal: who (scrambled), why and when, for two years. Nothing for a member who leaves on their own. */
export async function removalStatements(env, email, reason) {
  if (!lower(email) || !(await kitModuleOn(env, 'removal_record')) || !(await hasTable(env.DB, 'privacy_removals'))) return [];
  const hash = await scrambled(env, email);
  if (!hash) return [];
  const now = Date.now();
  return [env.DB.prepare(`insert into privacy_removals (email_hash, reason, removed_at, keep_until) values (?1, ?2, ?3, ?4)
    on conflict (email_hash) do update set reason = excluded.reason, removed_at = excluded.removed_at, keep_until = excluded.keep_until`)
    .bind(hash, reason || 'other', new Date(now).toISOString(), new Date(now + REMOVAL_DAYS * DAY).toISOString())];
}

/**
 * For the Super Admin's sign-up list only: address -> { reason, removed_at } for cards from someone removed in the last two
 * years. It informs, it never decides: a card is taken, shown and invited like any other.
 */
export async function removalsFor(env, emails) {
  const out = new Map();
  if (!emails.length || !(await kitModuleOn(env, 'removal_record')) || !(await hasTable(env.DB, 'privacy_removals'))) return out;
  const { results } = await env.DB.prepare('select email_hash, reason, removed_at from privacy_removals where keep_until > ?1').bind(nowIso()).all();
  if (!results.length) return out;
  const by = new Map(results.map((r) => [r.email_hash, r]));
  for (const e of new Set(emails.map(lower))) {
    const r = by.get(await scrambled(env, e));
    if (r) out.set(e, { reason: r.reason, removed_at: r.removed_at });
  }
  return out;
}

/** Records past their two years go every day, whatever the switch. */
export async function dropOldRemovals(env, now = Date.now()) {
  if (!(await hasTable(env.DB, 'privacy_removals'))) return 0;
  return (await env.DB.prepare('delete from privacy_removals where keep_until <= ?1').bind(new Date(now).toISOString()).run()).meta?.changes ?? 0;
}

/** The daily job: the time limits (when on), and old removal records (always). */
export async function runPrivacyDaily(env, at) {
  const records = await dropOldRemovals(env, at ? new Date(at).getTime() : Date.now());
  return json({ ...(await runTimeLimits(env, at)), records });
}
/** The 10-minute job. */
export const runPrivacyErasures = async (env) => json(await runErasures(env));
