// Emails a kit module draws itself (BETA-EMAILS-002, first used by beta_email_send): the module renders each email with
// the site's layout (public.js brandedEmail), and queueModuleEmails puts it in the email outbox, where send-emails
// (modules/senders.js runEmailOutbox) sends it like any other: a minute at a time, inside Brevo's daily allowance, with
// the fallbacks, retries and the Lab's outbox list. Nothing here sends.
//
// Three rules hold for every such email, whatever the module:
// - Off stops it: when its turn comes, it goes only while every switch it names is on (kitModuleOn); otherwise it is
//   cancelled, never sent late.
// - Once: an email with a `once` key is queued only if that person has no email with the same key already waiting or
//   sent. The check and the insert are one statement, so two presses at once can't queue it twice. One that was
//   refused (failed) or stopped (cancelled) can be queued again.
// - Only to someone who still wants it, checked again when its turn comes: not a demo or trashed account, not suspended
//   or hibernated (by the Super Admin, or for inactivity), and not an address that unsubscribed or marked one of our emails as spam (email_events). The
//   outbox's own checks apply too: no deleted or AI account, no empty address.
// - It keeps room for sign-in codes: the outbox sends these only while more than ROOM_KEPT of Brevo's emails for today
//   are left, as the member notice emails do (modules/senders.js); otherwise through a fallback sender when one is
//   ready, else they wait for the next day.
import { kitModuleOn } from './entitlements.js';
import { optedOutAddresses } from './modules/emailTracking.js';

/** The outbox template these emails are queued under. */
export const MODULE_EMAIL_TEMPLATE = 'module_email';

const MAX_SUBJECT = 200;
const MAX_HTML = 64 * 1024;
const MAX_TEXT = 16 * 1024;
const isKey = (s) => typeof s === 'string' && /^[a-z0-9_:.-]{1,80}$/i.test(s);
/** The only headers a module email may carry: a one-click unsubscribe (RFC 8058), https addresses only. */
function cleanHeaders(h) {
  if (!h || typeof h !== 'object') return null;
  const list = typeof h['List-Unsubscribe'] === 'string' ? h['List-Unsubscribe'] : '';
  if (!/^<https:\/\/[^\s<>]+>(, <https:\/\/[^\s<>]+>)?$/.test(list) || list.length > 1000) return null;
  return { 'List-Unsubscribe': list, ...(h['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click' ? { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : {}) };
}

/**
 * Whether these people may get a module email now: not demo or trashed accounts, not suspended or hibernated, and not
 * addresses that unsubscribed or marked one of our emails as spam. people: [{ id, email }]. Answers the ids that may.
 */
export async function stillWanted(env, people) {
  if (!people.length) return new Set();
  const ids = people.map((p) => p.id);
  const ok = new Set();
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    const marks = part.map((_, j) => '?' + (j + 1)).join(', ');
    // Suspended or hibernated by the Super Admin (member_status, 0069), or hibernated for inactivity (member_activity, 0058,
    // as hibernation.js and the rest of the site read it). A table missing before its migration leaves nobody out.
    const has = async (t) => Boolean(await env.DB.prepare("select 1 from sqlite_master where type = 'table' and name = ?1").bind(t).first());
    const sql = [`select p.id from profiles p where p.id in (${marks}) and coalesce(p.is_demo, 0) = 0 and p.trashed_at is null`,
      ...((await has('member_status')) ? ["not exists (select 1 from member_status s where s.profile_id = p.id and s.state in ('suspended', 'hibernated'))"] : []),
      ...((await has('member_activity')) ? ['not exists (select 1 from member_activity a where a.profile_id = p.id and a.hibernated_at is not null)'] : []),
    ].join(' and ');
    const rows = (await env.DB.prepare(sql).bind(...part).all()).results;
    for (const r of rows) ok.add(r.id);
  }
  const out = await optedOutAddresses(env, people.map((p) => p.email));
  for (const p of people) if (out.has(String(p.email ?? '').trim().toLowerCase())) ok.delete(p.id);
  return ok;
}

/** The switches an outbox row's email names, or null when its data is not a module email's. */
function switchesOf(data) {
  const ids = Array.isArray(data?.modules) ? data.modules : [];
  return ids.length && ids.every((id) => typeof id === 'string' && id) ? ids : null;
}

/**
 * Queues one email per entry: { profileId, subject, html, text }. `modules` are the switches that must all be on, now
 * and when each email's turn comes; `once` is the key that keeps a person from getting the same email twice; `tag` is
 * Brevo's tag. Answers { queued: [profileId...], skipped: [profileId...] } (skipped: already waiting or sent).
 */
export async function queueModuleEmails(env, { modules, once, tag = null, emails }) {
  if (!Array.isArray(modules) || !modules.length) throw new Error('queueModuleEmails: name the switches that must be on');
  if (!isKey(once)) throw new Error('queueModuleEmails: once must be a short key');
  for (const id of modules) if (!(await kitModuleOn(env, id))) return { queued: [], skipped: [], off: id };
  const queued = [];
  const skipped = [];
  for (let i = 0; i < emails.length; i += 50) {
    const chunk = emails.slice(i, i + 50);
    const statements = chunk.map((e) => {
      const subject = String(e.subject ?? '').slice(0, MAX_SUBJECT);
      const html = String(e.html ?? '');
      const text = String(e.text ?? '');
      if (!e.profileId || !subject || !html || html.length > MAX_HTML || text.length > MAX_TEXT) throw new Error('queueModuleEmails: an email is missing its parts or is too long');
      const headers = cleanHeaders(e.headers);
      const data = JSON.stringify({ modules, once, ...(isKey(tag) ? { tag } : {}), subject, html, text, ...(headers ? { headers } : {}) });
      return env.DB.prepare(`insert into email_outbox (template, profile_id, data) select ?1, ?2, ?3
        where not exists (select 1 from email_outbox where template = ?1 and profile_id = ?2 and status in ('queued', 'sent')
          and json_extract(data, '$.once') = ?4)`).bind(MODULE_EMAIL_TEMPLATE, e.profileId, data, once);
    });
    const results = await env.DB.batch(statements);
    results.forEach((r, k) => (r.meta.changes ? queued : skipped).push(chunk[k].profileId));
  }
  return { queued, skipped };
}

/** How the emails with this key stand: { queued, sent, failed, cancelled, people } (people: anyone with one waiting or sent). */
export async function moduleEmailCounts(env, once) {
  const out = { queued: 0, sent: 0, failed: 0, cancelled: 0, people: 0 };
  if (!isKey(once)) return out;
  const { results } = await env.DB.prepare(`select status, count(*) as n from email_outbox where template = ?1 and json_extract(data, '$.once') = ?2 group by status`)
    .bind(MODULE_EMAIL_TEMPLATE, once).all();
  for (const r of results) if (r.status in out) out[r.status] = r.n;
  out.people = (await env.DB.prepare(`select count(distinct profile_id) as n from email_outbox where template = ?1 and json_extract(data, '$.once') = ?2 and status in ('queued', 'sent')`)
    .bind(MODULE_EMAIL_TEMPLATE, once).first())?.n ?? 0;
  return out;
}

/** The ids of everyone who already has this email waiting or sent. */
export async function moduleEmailRecipients(env, once) {
  if (!isKey(once)) return new Set();
  const { results } = await env.DB.prepare(`select distinct profile_id from email_outbox where template = ?1 and json_extract(data, '$.once') = ?2 and status in ('queued', 'sent')`)
    .bind(MODULE_EMAIL_TEMPLATE, once).all();
  return new Set(results.map((r) => r.profile_id));
}

/**
 * send-emails' prepare for a module email: its data, or null (cancel) when a switch it names is off, a part is missing,
 * or the person no longer wants it (stillWanted). `to` is the address it would go to.
 */
export async function prepareModuleEmail(env, data, profileId, to) {
  const ids = switchesOf(data);
  if (!ids || typeof data.subject !== 'string' || !data.subject || typeof data.html !== 'string' || !data.html) return null;
  for (const id of ids) if (!(await kitModuleOn(env, id))) return null;
  if (!(await stillWanted(env, [{ id: profileId, email: to }])).has(profileId)) return null;
  return data;
}

/** send-emails' render for a module email: drawn when it was queued, so it goes as it is. */
export function renderModuleEmail(data) {
  const headers = cleanHeaders(data.headers);
  return { subject: data.subject, html: data.html, text: typeof data.text === 'string' ? data.text : '', ...(headers ? { headers } : {}) };
}
