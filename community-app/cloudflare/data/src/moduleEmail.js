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
// - The outbox's own checks still apply when it is sent: no deleted or AI account, no empty address.
import { kitModuleOn } from './entitlements.js';

/** The outbox template these emails are queued under. */
export const MODULE_EMAIL_TEMPLATE = 'module_email';

const MAX_SUBJECT = 200;
const MAX_HTML = 64 * 1024;
const MAX_TEXT = 16 * 1024;
const isKey = (s) => typeof s === 'string' && /^[a-z0-9_:.-]{1,80}$/i.test(s);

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
      const data = JSON.stringify({ modules, once, ...(isKey(tag) ? { tag } : {}), subject, html, text });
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

/** send-emails' prepare for a module email: its data, or null (cancel) when a switch it names is off or a part is missing. */
export async function prepareModuleEmail(env, data) {
  const ids = switchesOf(data);
  if (!ids || typeof data.subject !== 'string' || !data.subject || typeof data.html !== 'string' || !data.html) return null;
  for (const id of ids) if (!(await kitModuleOn(env, id))) return null;
  return data;
}

/** send-emails' render for a module email: drawn when it was queued, so it goes as it is. */
export function renderModuleEmail(data) {
  return { subject: data.subject, html: data.html, text: typeof data.text === 'string' ? data.text : '' };
}
