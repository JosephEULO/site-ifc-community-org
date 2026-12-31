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
import { sentCopiesExist } from './emailInsights.js';
import { emailEventsExist } from './emailTracking.js';
import { frontRead } from './frontSiteSync.js';
import { mediaPrefixes } from './memberActions.js';
import { lowerMail, memberAddresses, OWN_CARD } from './memberAddresses.js';

const DAY = 86400e3;
const ago = (ms, now = Date.now()) => new Date(now - ms).toISOString();
const parse = (s) => { try { return typeof s === 'string' ? JSON.parse(s) : s ?? null; } catch { return null; } };
const hasTable = async (db, table) => Boolean(await db.prepare("select 1 as ok from sqlite_master where type = 'table' and name = ?1").bind(table).first());

/** How long things are kept while data_time_limits is on (owner, 2026-12-31). */
export const LIMITS = { signupDays: 365, contactDays: 365, auditDays: 1095 };
/** How long a removal record is kept (owner, 2026-12-31: second chances, with proof of change). */
export const REMOVAL_DAYS = 730;

// The website's database ----------------------------------------------------------------------------------------------

const IN_LIST = 'in (select value from json_each(?1))';
/** No newer sign-up of theirs is left, so nothing else of the old one is still in use. */
const NO_CARD = (table) => `not exists (select 1 from onboarding_signups c where lower(c.email) = lower(${table}.email))`;
/**
 * Every write this file may make to FRONT_DB. ?1 is a JSON list of addresses (oldMessages: a date), ?2 a moment: nothing
 * newer goes. The website keeps one card per address and renews it when someone signs up again (created_at stays, updated_at
 * moves), so a card counts by the newer of the two, and an agreement or a newsletter choice stays while such a card does.
 */
const FRONT_SQL = {
  cards: ['onboarding_signups', `delete from onboarding_signups where lower(email) ${IN_LIST} and max(julianday(created_at), julianday(updated_at)) <= julianday(?2)`],
  newsletter: ['newsletter_subscribers', `delete from newsletter_subscribers where lower(email) ${IN_LIST} and julianday(created_at) <= julianday(?2) and ${NO_CARD('newsletter_subscribers')}`],
  code: ['signup_kindness_code', `delete from signup_kindness_code where lower(email) ${IN_LIST} and julianday(agreed_at) <= julianday(?2) and ${NO_CARD('signup_kindness_code')}`],
  // The log's lines, also those written since (an email that was still on its way), except about a message sent since.
  events: ['signup_events', `delete from signup_events where lower(email) ${IN_LIST} and (julianday(created_at) <= julianday(?2) or event not like 'contact%') and ${NO_CARD('signup_events')}`],
  // A message sent as a concern may be about someone's safety: a person decides about those, not this job.
  messages: ['contact_messages', `delete from contact_messages where lower(email) ${IN_LIST} and julianday(created_at) <= julianday(?2) and topic <> 'concern'`],
  oldMessages: ['contact_messages', "delete from contact_messages where julianday(created_at) < julianday(?1) and topic <> 'concern'"],
  // The log's lines about a message, once the message is gone: "#12 topic". Those about a concern stay with it.
  oldContactLines: ['signup_events', "delete from signup_events where event like 'contact%' and julianday(created_at) < julianday(?1) and not exists (select 1 from contact_messages m where signup_events.detail || ' ' like '#' || m.id || ' %')"],
};
/** In this order: the card first, because the rest ask whether one is left. */
const PERSON = ['cards', 'newsletter', 'code', 'events', 'messages'];

async function frontRun(env, name, ...binds) {
  const entry = Object.hasOwn(FRONT_SQL, name) ? FRONT_SQL[name] : null;
  if (!entry) throw new Error('That write to the website’s database is not allowed.');
  if (!(await hasTable(frontRead(env.FRONT_DB), entry[0]))) return 0;
  return (await env.FRONT_DB.prepare(entry[1]).bind(...binds).run()).meta?.changes ?? 0;
}

const frontHasPhotos = async (env) => Boolean(await frontRead(env.FRONT_DB).prepare("select 1 as ok from pragma_table_info('onboarding_signups') where name = 'photo_key'").first());

/** The website's sign-up photo keys for these addresses, on cards no newer than a moment (the column came with its migration 0004). */
async function frontPhotoKeys(env, emails, before) {
  if (!(await frontHasPhotos(env))) return [];
  return (await frontRead(env.FRONT_DB).prepare(`select photo_key from onboarding_signups where lower(email) ${IN_LIST} and max(julianday(created_at), julianday(updated_at)) <= julianday(?2) and photo_key is not null`)
    .bind(JSON.stringify(emails), before).all()).results.map((r) => r.photo_key);
}

/**
 * Sign-up photos go, from MEDIA and the nightly backup, except one another card still shows: the website and the community
 * share the file, and a renewed card keeps its photo. gone: the community cards (ids) and website cards (emails) on their
 * way out, which don't count. A failure throws, so a deletion isn't marked done while its photo is still there.
 */
async function dropPhotos(env, keys, { ids = [], emails = [] } = {}) {
  const mine = [...new Set(keys)].filter((k) => typeof k === 'string' && PHOTO_KEY.test(k));
  if (!mine.length) return;
  if (!env.MEDIA) throw new Error('waiting: no media storage here');
  const list = JSON.stringify(mine);
  const kept = new Set((await env.DB.prepare(`select photo_key from onboarding_signups where photo_key ${IN_LIST} and id not in (select value from json_each(?2))`).bind(list, JSON.stringify(ids)).all()).results.map((r) => r.photo_key));
  if (env.FRONT_DB && (await frontHasPhotos(env))) {
    for (const r of (await frontRead(env.FRONT_DB).prepare(`select photo_key from onboarding_signups where photo_key ${IN_LIST} and lower(email) not in (select value from json_each(?2))`).bind(list, JSON.stringify(emails)).all()).results) kept.add(r.photo_key);
  }
  const free = mine.filter((k) => !kept.has(k));
  for (let i = 0; i < free.length; i += 1000) {
    const some = free.slice(i, i + 1000);
    await env.MEDIA.delete(some);
    if (env.MEDIA_BACKUP) await env.MEDIA_BACKUP.delete(some.map((k) => `current/${k}`));
  }
}

async function clearWebsite(env, email, before) {
  await dropPhotos(env, await frontPhotoKeys(env, [email], before), { emails: [email] });
  for (const name of PERSON) await frontRun(env, name, JSON.stringify([email]), before);
}

/** Whether someone has used this address with us again since a moment: a new account, a new card here or on the website. */
async function cameBack(env, email, since) {
  if (await env.DB.prepare('select 1 as ok from profiles where lower(email) = ?1 and deleted_at is null').bind(email).first()) return true;
  if (await env.DB.prepare('select 1 as ok from onboarding_signups where lower(email) = ?1 and max(julianday(created_at), julianday(updated_at)) > julianday(?2)').bind(email, since).first()) return true;
  if (!env.FRONT_DB) return false;
  const front = frontRead(env.FRONT_DB);
  for (const [table, when] of [['onboarding_signups', 'max(julianday(created_at), julianday(updated_at))'], ['newsletter_subscribers', 'julianday(created_at)']]) {
    if ((await hasTable(front, table)) && (await front.prepare(`select 1 as ok from ${table} where lower(email) = ?1 and ${when} > julianday(?2)`).bind(email, since).first())) return true;
  }
  return false;
}

// Deleting everywhere --------------------------------------------------------------------------------------------------

export const ERASE_JOBS = ['website', 'brevo', 'onesignal', 'uploads'];

/**
 * The statements an account's erase adds to its own batch (operations.js eraseStatements), so the work outside this
 * database is written down in the same all-or-nothing step and can't be forgotten. One website and one Brevo job for each
 * address of theirs (memberAddresses.js). An address is held in the queue only until its job is done, then blanked. The
 * erase puts these after its own clean-up by card, because the last one removes a card.
 */
export async function queueErasureStatements(env, id, email) {
  if (!(await kitModuleOn(env, 'erase_everywhere'))) return [];
  if (!(await hasTable(env.DB, 'privacy_erasures'))) {
    console.error('erase everywhere is on, but migration 0490 hasn’t run: nothing outside this database was queued');
    return [];
  }
  const at = nowIso();
  const mail = lowerMail(email);
  const addresses = await memberAddresses(env, id, email);
  const projects = (await env.DB.prepare('select id from projects where owner_id = ?1').bind(id).all()).results.map((r) => r.id);
  const photos = (await env.DB.prepare(`select photo_key from onboarding_signups where ${OWN_CARD} and photo_key is not null`).bind(id, mail).all())
    .results.map((r) => r.photo_key);
  const add = (job, detail) => env.DB.prepare('insert into privacy_erasures (id, job, detail, created_at, next_try_at) values (?1, ?2, ?3, ?4, ?4)')
    .bind(crypto.randomUUID(), job, JSON.stringify(detail), at);
  // The address they sign in with is theirs in Brevo, whoever's old card also has it; any other only if nobody else's has.
  const theirs = [...new Set([...addresses.website, ...addresses.account.filter((a) => a === mail)])];
  return [
    ...addresses.website.map((a) => add('website', { email: a })),
    ...theirs.map((a) => add('brevo', { email: a })),
    add('onesignal', { id }),
    add('uploads', { id, projects, photos }),
    // The community's own newsletter list, under every address of theirs (the erase itself clears the sign-in address).
    env.DB.prepare('delete from newsletter_subscribers where lower(email) in (select value from json_each(?1))').bind(JSON.stringify(theirs)),
    // The community's copy of a sign-up card with their address that was never tied to an account.
    env.DB.prepare('delete from onboarding_signups where profile_id is null and lower(email) = ?1').bind(mail),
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
  brevo: async (env, d, row) => {
    // Someone who came back with the same address since then needs their emails: theirs now, so it stays.
    if (await cameBack(env, d.email, row.created_at)) return;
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
    const prefixes = mediaPrefixes(d.id, d.projects ?? []);
    // challenge-scripts/<challenge>/<member>/<file>: every one of theirs, also one an entry no longer names.
    const theirs = (key) => prefixes.some((p) => key.startsWith(p)) || (key.startsWith('challenge-scripts/') && key.split('/')[2] === d.id);
    for (const prefix of prefixes) await dropPrefix(env.MEDIA, prefix);
    await dropPrefix(env.MEDIA, 'challenge-scripts/', theirs);
    await dropPhotos(env, d.photos ?? []);
    // The backup's copies too (mediaBackup.js: current/<key>, and versions/<day>/<key> for what an upload replaced).
    // Only after the originals, so a night's copy can't bring one back.
    if (!env.MEDIA_BACKUP) return;
    for (const prefix of prefixes) await dropPrefix(env.MEDIA_BACKUP, `current/${prefix}`);
    await dropPrefix(env.MEDIA_BACKUP, 'current/challenge-scripts/', (key) => theirs(key.slice('current/'.length)));
    await dropPrefix(env.MEDIA_BACKUP, 'versions/', (key) => theirs(key.split('/').slice(2).join('/')));
  },
};

/** Everything under a prefix goes, or only the keys that match. */
async function dropPrefix(bucket, prefix, match = null) {
  let cursor;
  do {
    const page = await bucket.list({ prefix, cursor, limit: 1000 });
    const keys = page.objects.map((o) => o.key).filter((k) => !match || match(k));
    if (keys.length) await bucket.delete(keys);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}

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

/**
 * A card here whose time is up: never joined, no account under its address, and nothing on it newer than the limit (they
 * signed up again, edited it, or were invited), with no invite link that still works. ?1 the limit, ?2 now.
 */
const OLD_CARD = `profile_id is null and status <> 'joined'
  and max(julianday(created_at), julianday(updated_at), coalesce(julianday(invited_at), 0)) < julianday(?1)
  and (invite_token is null or invite_expires_at is null or julianday(invite_expires_at) < julianday(?2))
  and not exists (select 1 from profiles p where lower(p.email) = lower(onboarding_signups.email) and p.deleted_at is null)`;
const PER_PAGE = 500;
const MAX_PAGES = 100; // 50,000 of the website's old cards looked at in a run
const MAX_CARDS = 10_000; // community cards in a run; the rest wait for the next day

/** Of these website addresses, the ones still in use here: a member's (sign-in or card), or on a card other than those in going. */
async function stillUsed(env, emails, going) {
  const list = JSON.stringify(emails);
  const rows = [
    ...(await env.DB.prepare(`select lower(email) as a, null as b from profiles where deleted_at is null and lower(email) ${IN_LIST}`).bind(list).all()).results,
    ...(await env.DB.prepare(`select id, lower(email) as a, lower(website_email) as b from onboarding_signups where lower(email) ${IN_LIST} or lower(website_email) ${IN_LIST}`).bind(list).all()).results.filter((r) => !going.has(r.id)),
  ];
  return new Set(rows.flatMap((r) => [r.a, r.b]).filter(Boolean));
}

/** The website's addresses past the limit that nobody here uses any more, page by page. */
async function* oldWebsiteAddresses(env, cut, going) {
  const front = frontRead(env.FRONT_DB);
  if (!(await hasTable(front, 'onboarding_signups'))) return;
  let after = 0;
  for (let i = 0; i < MAX_PAGES; i += 1) {
    const rows = (await front.prepare(`select id, lower(email) as email from onboarding_signups where id > ?1
      and max(julianday(created_at), julianday(updated_at)) < julianday(?2) order by id limit ${PER_PAGE}`).bind(after, cut).all()).results;
    if (!rows.length) return;
    after = rows[rows.length - 1].id;
    const used = await stillUsed(env, rows.map((r) => r.email), going);
    const due = rows.map((r) => r.email).filter((e) => !used.has(e));
    if (due.length) yield due;
    if (rows.length < PER_PAGE) return;
  }
}

/**
 * The community's cards whose time is up. The website renews its card in place when someone signs up again, and the copy here
 * keeps its old dates (frontSiteSync.js copies new cards only), so one whose website card is newer than the limit stays.
 */
async function oldCards(env, cut, moment) {
  const cards = (await env.DB.prepare(`select id, lower(email) as email, lower(website_email) as website, photo_key from onboarding_signups where ${OLD_CARD} order by created_at limit ${MAX_CARDS}`).bind(cut, moment).all()).results;
  if (!cards.length || !env.FRONT_DB || !(await hasTable(frontRead(env.FRONT_DB), 'onboarding_signups'))) return cards;
  const list = JSON.stringify([...new Set(cards.flatMap((c) => [c.email, c.website]).filter(Boolean))]);
  const renewed = new Set((await frontRead(env.FRONT_DB).prepare(`select lower(email) as email from onboarding_signups where lower(email) ${IN_LIST} and max(julianday(created_at), julianday(updated_at)) >= julianday(?2)`)
    .bind(list, cut).all()).results.map((r) => r.email));
  return cards.filter((c) => !renewed.has(c.email) && !renewed.has(c.website));
}

/**
 * The daily job: sign-ups who never joined, and contact messages, once they are past their limit. Counts only. dry: the
 * same counts without removing anything, whatever the switch, for the owner to see before switching it on.
 */
export async function runTimeLimits(env, at = null, { dry = false } = {}) {
  if (!dry && !(await kitModuleOn(env, 'data_time_limits'))) return { off: true };
  const now = at ? new Date(at).getTime() : Date.now();
  const cut = ago(LIMITS.signupDays * DAY, now);
  const contactCut = ago(LIMITS.contactDays * DAY, now);
  const moment = new Date(now).toISOString();
  const cards = await oldCards(env, cut, moment);
  if (!dry && cards.length) {
    await dropPhotos(env, cards.map((c) => c.photo_key), { ids: cards.map((c) => c.id) });
    const ids = JSON.stringify(cards.map((c) => c.id));
    // As the Super Admin's own Remove does (onboardingCards.js): the card's email events and copies go with it.
    await env.DB.batch([
      ...((await emailEventsExist(env)) ? [env.DB.prepare(`delete from email_events where email in (select lower(email) from onboarding_signups where id ${IN_LIST})`).bind(ids)] : []),
      ...((await sentCopiesExist(env)) ? [env.DB.prepare(`delete from email_sent_copies where signup_id ${IN_LIST}`).bind(ids)] : []),
      env.DB.prepare(`delete from onboarding_signups where id ${IN_LIST}`).bind(ids),
    ]);
  }
  let website = 0; let messages = 0;
  if (env.FRONT_DB) {
    // In a dry run the cards above are still there: they don't keep their website copy.
    for await (const due of oldWebsiteAddresses(env, cut, new Set(cards.map((c) => c.id)))) {
      if (dry) { website += due.length; continue; }
      const list = JSON.stringify(due);
      await dropPhotos(env, await frontPhotoKeys(env, due, cut), { emails: due });
      website += await frontRun(env, 'cards', list, cut);
      // Lines written later about a card that is gone (an email that was sent) go too; a renewed card keeps its own.
      await frontRun(env, 'events', list, moment);
      await frontRun(env, 'code', list, moment);
    }
    if (dry) {
      const front = frontRead(env.FRONT_DB);
      messages = (await hasTable(front, 'contact_messages'))
        ? (await front.prepare("select count(*) as n from contact_messages where julianday(created_at) < julianday(?1) and topic <> 'concern'").bind(contactCut).first())?.n ?? 0 : 0;
    } else {
      messages = await frontRun(env, 'oldMessages', contactCut);
      await frontRun(env, 'oldContactLines', contactCut);
    }
  }
  return { signups: cards.length, website, messages };
}

/** For the upkeep preview: what the time limits would remove today, also while they are off. Counts only; null if it can't tell. */
export async function previewTimeLimits(env) {
  try { return await countTimeLimits(env); } catch (e) {
    console.error('time limits: the counts could not be made', { error: e?.name ?? 'Error' });
    return null;
  }
}
async function countTimeLimits(env) {
  const staffLog = (await env.DB.prepare('select count(*) as n from audit_log where coalesce(at, created_at) < ?1').bind(ago(LIMITS.auditDays * DAY)).first())?.n ?? 0;
  return { on: await kitModuleOn(env, 'data_time_limits'), ...(await runTimeLimits(env, null, { dry: true })), staffLog };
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
  // Clearing the status takes the yes back whatever the switch, so an old yes never counts for a later status.
  if (status == null) return { statements: (await hasTable(env.DB, 'privacy_union_consent')) ? [env.DB.prepare('delete from privacy_union_consent where profile_id = ?1').bind(id)] : [] };
  const c = await unionConsent(env, id);
  if (!c.ask) return { statements: [] };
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
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('tifc-removal:' + lowerMail(email)));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Beside a staff removal: who (scrambled), why and when, for two years. Nothing for a member who leaves on their own. */
export async function removalStatements(env, email, reason) {
  if (!lowerMail(email) || !(await kitModuleOn(env, 'removal_record')) || !(await hasTable(env.DB, 'privacy_removals'))) return [];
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
  for (const e of new Set(emails.map(lowerMail))) {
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
