// The wording editor (EMAILSEND-002, owner Dec 20, 2026: "If I click a link, it will open up in another window, and I can
// check it, or maybe I can change the wording"). Part of email_send_controls (migration 0072, off to start; table
// email_wording_versions from migration 0073). Only the Super Admin; every route answers 404 module_off while the switch is
// off or its row is missing, like the other email_send_controls routes, and 409 "not ready" before migration 0073.
//   GET  /admin/onboarding/email/wording?email=1                the built-in words, the live (approved) version, the waiting
//                                                               draft and every version with who saved and approved it, when
//   POST /admin/onboarding/email/wording          { email, subject, blocks }   save a DRAFT (validated); nothing changes live
//   POST /admin/onboarding/email/wording/approve  { email, versionId }         "Approve and use": that version becomes live
//   POST /admin/onboarding/email/wording/restore  { email, versionId }         a new draft with an older version's words
// Only the subject and the text blocks can change (heading, greeting, body, button words, small print). The layout, the
// join link, the signature, the footer (why you got this, email settings, unsubscribe), the organisation's name and legal
// line and its address are the layout's own and never editable. Every edited word is escaped where the email is drawn
// (emailLayout.js brandedEmail, senders.js renderInviteEmail); links can't be typed into the words, and only the known
// placeholders are accepted ({{first_name}}, {{link_days}}, and in the body {{whatsapp_link}} and {{kindness_code_link}},
// INVITE-010), with the ones a block needs kept. Sends always use the latest
// APPROVED version; with none, or while the switch is off, the email is exactly the built-in one. Every save, approval and
// restore is audited (ids, version numbers and field names only, never the words or an address).
import { anyone } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { httpsUrl } from '../emailSignatureArea.js';
import { adminCardV2On, switchedOff } from './onboardingShared.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isSuperAdmin = (actor) => actor.signedIn && actor.role === 'super_admin';

/** The placeholders and what each stands for. */
export const PLACEHOLDERS = Object.freeze({ first_name: 'The person’s first name', link_days: 'How many days the join link works (30)',
  whatsapp_link: 'A link to the WhatsApp group', kindness_code_link: 'A link to the Kindness Code' });
/** How long a join link works (senders.js onboardingLinkFor makes it for 30 days). */
export const LINK_DAYS = '30';

/**
 * The link placeholders (INVITE-010, owner Dec 26, 2026: the WhatsApp group and the Kindness Code in the invitation). The
 * Super Admin still can't type an address into the words: a placeholder becomes a link whose words and address are set
 * here. The Kindness Code page is public. The WhatsApp invite is only for people we invite, so its address is never in the
 * code or the database: it comes from the Worker setting INVITE_WHATSAPP_URL (this email only), else WHATSAPP_FOUNDING_URL
 * (which would also show in every email's footer, emailSignatureArea.js). While words use a link that isn't set, they can't
 * be approved and nothing is sent with them (missingLinks).
 */
export const KINDNESS_CODE_URL = 'https://www.theindiefilmcollective.org/kindness-code';
const LINK_WORDS = Object.freeze({ whatsapp_link: 'WhatsApp group', kindness_code_link: 'Kindness Code' });
const LINK_TOKEN = /\{\{[^\S\r\n]*(whatsapp_link|kindness_code_link)[^\S\r\n]*\}\}/g;
/** Each link placeholder's address, '' when it isn't set. */
export function wordingLinks(env) {
  return { whatsapp_link: httpsUrl(env?.INVITE_WHATSAPP_URL) || httpsUrl(env?.WHATSAPP_FOUNDING_URL), kindness_code_link: KINDNESS_CODE_URL };
}
/** The link placeholders these words use whose address isn't set. */
export function missingLinks(w, links) {
  const used = [...Object.values(w?.blocks ?? {}).join('\n').matchAll(LINK_TOKEN)].map((m) => m[1]);
  return [...new Set(used)].filter((k) => !links?.[k]);
}
export const LINK_NOT_SET = Object.freeze({ error: 'These words use the WhatsApp link, but its address isn’t set in the data service’s settings yet. Nothing was sent.', code: 'link_not_set' });
/** The link placeholders drawn into finished HTML (anchor(href, words)), into plain text, or as their words alone. */
export const linksInHtml = (html, links, anchor) => String(html).replace(LINK_TOKEN, (_, k) => (links?.[k] ? anchor(links[k], LINK_WORDS[k]) : LINK_WORDS[k]));
export const linksInText = (text, links) => String(text).replace(LINK_TOKEN, (_, k) => LINK_WORDS[k] + (links?.[k] ? ` (${links[k]})` : ''));
export const linkWordsOnly = (text) => linksInText(text, null);

/**
 * The editable parts of each email, in order: the most characters, whether new lines are allowed, the placeholders it may
 * use and the ones it must keep. Only email 1 (the invite) has words this service sends.
 */
export const WORDING_FIELDS = Object.freeze({
  '1': Object.freeze([
    { key: 'subject', max: 150, multiline: false, allowed: ['first_name'], required: [] },
    { key: 'heading', max: 120, multiline: false, allowed: ['first_name'], required: [] },
    { key: 'greeting', max: 120, multiline: false, allowed: ['first_name'], required: ['first_name'] },
    { key: 'body', max: 1500, multiline: true, allowed: ['first_name', 'link_days', 'whatsapp_link', 'kindness_code_link'], required: [] },
    { key: 'button', max: 40, multiline: false, allowed: [], required: [] },
    { key: 'small', max: 600, multiline: true, allowed: ['link_days'], required: ['link_days'] },
  ]),
});
export const BLOCK_KEYS = ['heading', 'greeting', 'body', 'button', 'small'];

/** The built-in words of each email, as senders.js renderInviteEmail writes them (version 0). */
export const BUILT_IN = Object.freeze({
  '1': Object.freeze({
    subject: 'You’re invited to the Indie Film Collective',
    blocks: Object.freeze({
      heading: 'Your spot is *ready*',
      greeting: 'Hi {{first_name}},',
      body: 'Thanks for signing up. Your spot in the Indie Film Collective is ready: actors, artists and filmmakers sharing work, crewing up and making films together.',
      button: 'Come join us',
      small: 'The link works for {{link_days}} days. It fills in the join form with what you told us; you sign in with a code we email you, or with Google. If this wasn’t you, ignore this email.',
    }),
  }),
});

// Spaces inside the braces are fine, a new line isn't: the body is drawn line by line, so a split placeholder would show as typed.
const TOKEN = /\{\{[^\S\r\n]*([^{}]*?)[^\S\r\n]*\}\}/g;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;
const LINKISH = /(https?:\/\/|www\.|mailto:|javascript:|data:)/i;

/**
 * Checks one email's words. Answers a list of problems, each { field, code, placeholder? }:
 * missing, too_long, new_line, bad_characters, link, unknown_placeholder, broken_placeholder, required_placeholder.
 * An empty list means the words can be saved.
 */
export function validateWording(series, subject, blocks) {
  const fields = WORDING_FIELDS[series];
  if (!fields) return [{ field: 'email', code: 'not_editable' }];
  const values = { subject, ...(blocks && typeof blocks === 'object' && !Array.isArray(blocks) ? blocks : {}) };
  const problems = [];
  for (const f of fields) {
    const raw = values[f.key];
    if (typeof raw !== 'string' || !raw.trim()) { problems.push({ field: f.key, code: 'missing' }); continue; }
    const v = raw.trim();
    if ([...v].length > f.max) problems.push({ field: f.key, code: 'too_long', max: f.max });
    if (!f.multiline && /[\r\n]/.test(v)) problems.push({ field: f.key, code: 'new_line' });
    if (CONTROL.test(v)) problems.push({ field: f.key, code: 'bad_characters' });
    if (LINKISH.test(v)) problems.push({ field: f.key, code: 'link' });
    const used = new Set();
    for (const m of v.matchAll(TOKEN)) {
      const name = m[1];
      if (!f.allowed.includes(name)) problems.push({ field: f.key, code: 'unknown_placeholder', placeholder: name.slice(0, 40) });
      else used.add(name);
    }
    // Braces left over once the real placeholders are taken out: "{first_name}", "{{first_name}" or a stray "}}".
    if (/[{}]/.test(v.replace(TOKEN, ''))) problems.push({ field: f.key, code: 'broken_placeholder' });
    for (const need of f.required) if (!used.has(need)) problems.push({ field: f.key, code: 'required_placeholder', placeholder: need });
  }
  // Anything else sent along is not an editable part.
  for (const k of Object.keys(values)) if (!fields.some((f) => f.key === k)) problems.push({ field: k.slice(0, 40), code: 'not_editable' });
  return problems;
}

/** The words cleaned for keeping: trimmed, Windows line ends made plain, only the editable parts. */
function cleanWording(series, subject, blocks) {
  const out = {};
  for (const k of BLOCK_KEYS) if (WORDING_FIELDS[series].some((f) => f.key === k)) out[k] = String(blocks[k]).trim().replace(/\r\n?/g, '\n');
  return { subject: String(subject).trim().replace(/\s+/g, ' '), blocks: out };
}

/**
 * The words with their placeholders filled. A first name that's missing takes its space with it ("Hi {{first_name}}," reads
 * "Hi,"). The values are plain text: the layout escapes everything it draws.
 */
export function fillWording(w, { firstName = '', linkDays = LINK_DAYS } = {}) {
  const name = String(firstName ?? '').trim();
  const fill = (s) => String(s ?? '')
    .replace(name ? /\{\{\s*first_name\s*\}\}/g : /\s*\{\{\s*first_name\s*\}\}/g, name)
    .replace(/\{\{\s*link_days\s*\}\}/g, String(linkDays));
  const blocks = {};
  for (const [k, v] of Object.entries(w.blocks ?? {})) blocks[k] = fill(v);
  return { subject: fill(w.subject).replace(/^\s+/, ''), blocks };
}

/** The switch, strictly (the same as emailSendControls.js sendControlsOn; here so senders.js can read it without a cycle). */
async function switchOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'email_send_controls'").first();
  return row?.enabled === 1 && (await adminCardV2On(env));
}

const noTable = (e) => /no such table/i.test(String(e?.message ?? e));
const parseBlocks = (s) => { try { const v = JSON.parse(s); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };
const rowWording = (r) => ({ id: r.id, version: r.version, subject: r.subject, blocks: parseBlocks(r.blocks) });

/** The live (latest approved) version's row, or null. Throws "no such table" before migration 0073. */
async function liveRow(env, series) {
  return env.DB.prepare(`select * from email_wording_versions where template = ?1 and status = 'approved'
    order by approved_at desc, version desc limit 1`).bind(series).first();
}

/**
 * What a send of this email uses: the latest APPROVED version ({ id, version, subject, blocks }), or null for the built-in
 * words: while the switch is off, before migration 0073, and when nothing was approved yet. Never throws for a missing table.
 */
export async function liveWording(env, series) {
  if (!WORDING_FIELDS[series]) return null;
  try {
    if (!(await switchOn(env))) return null;
    const r = await liveRow(env, series);
    return r ? rowWording(r) : null;
  } catch (e) { if (noTable(e)) return null; throw e; }
}

/** One version as the screen needs it (no words in the list; who by display name). */
async function versionList(env, series) {
  const { results } = await env.DB.prepare(`select v.id, v.version, v.status, v.restored_from, v.created_at, v.approved_at,
      c.display_name as created_name, a.display_name as approved_name
    from email_wording_versions v left join profiles c on c.id = v.created_by left join profiles a on a.id = v.approved_by
    where v.template = ?1 order by v.version desc limit 100`).bind(series).all();
  return results;
}

async function guard(env, actor, request, { body = true } = {}) {
  if (!actor.signedIn) return { res: json({ error: 'Sign in first.' }, 401) };
  if (!isSuperAdmin(actor)) return { res: json({ error: 'Only the Super Admin can do this.' }, 403) };
  if (!(await switchOn(env))) return { res: switchedOff() };
  if (!body) return { body: {} };
  try { return { body: (await readJson(request, 32 * 1024)) ?? {} }; } catch { return { res: json({ error: 'That request can’t be read.' }, 400) }; }
}
const notReady = () => json({ error: 'The wording editor isn’t ready yet (its database update hasn’t run).', code: 'not_ready' }, 409);
const notEditable = () => json({ error: 'That email’s words can’t be changed here.', code: 'not_editable' }, 400);
const audit = (env, actorId, action, summary, series, target, detail) =>
  auditStatement(env, actorId, 'onboarding', summary, { action: `onboarding.${action}`, kind: 'email_wording', target, detail: { series, ...detail } });

/** The screen's whole view of one email's words. */
async function wordingView(env, series) {
  const live = await liveRow(env, series);
  const versions = await versionList(env, series);
  const liveVersion = live?.version ?? 0;
  // The draft waiting: the newest version saved after the live one, while it is still a draft.
  const newest = versions[0] && versions[0].status === 'draft' && versions[0].version > liveVersion ? versions[0] : null;
  const draft = newest ? await env.DB.prepare('select * from email_wording_versions where id = ?1').bind(newest.id).first() : null;
  return {
    ok: true, email: series,
    fields: WORDING_FIELDS[series].map((f) => ({ key: f.key, max: f.max, multiline: f.multiline, allowed: f.allowed, required: f.required })),
    placeholders: PLACEHOLDERS,
    builtIn: BUILT_IN[series],
    live: live ? { ...rowWording(live), approvedAt: live.approved_at } : { id: null, version: 0, ...BUILT_IN[series], approvedAt: null },
    draft: draft ? { ...rowWording(draft), createdAt: draft.created_at, restoredFrom: draft.restored_from ?? null } : null,
    versions: versions.map((v) => ({
      id: v.id, version: v.version, status: v.status, live: Boolean(live) && v.id === live.id, restoredFrom: v.restored_from ?? null,
      createdBy: v.created_name ?? null, createdAt: v.created_at, approvedBy: v.approved_name ?? null, approvedAt: v.approved_at ?? null,
    })),
  };
}

const seriesOf = (v) => String(v ?? '');

/** GET /admin/onboarding/email/wording?email= */
async function getWording({ env, actor, request }) {
  const g = await guard(env, actor, request, { body: false });
  if (g.res) return g.res;
  const series = seriesOf(new URL(request.url).searchParams.get('email'));
  if (!WORDING_FIELDS[series]) return notEditable();
  try { return json(await wordingView(env, series)); } catch (e) { if (noTable(e)) return notReady(); throw e; }
}

/** POST /admin/onboarding/email/wording { email, subject, blocks }: a new draft version. */
async function saveWording({ env, actor, request }) {
  const g = await guard(env, actor, request);
  if (g.res) return g.res;
  const series = seriesOf(g.body.email);
  if (!WORDING_FIELDS[series]) return notEditable();
  const problems = validateWording(series, g.body.subject, g.body.blocks);
  if (problems.length) return json({ error: 'Some of the words can’t be saved. Fix the marked parts.', code: 'invalid', problems }, 400);
  const w = cleanWording(series, g.body.subject, g.body.blocks);
  const id = crypto.randomUUID();
  const now = nowIso();
  try {
    // The next number for this email, taken in the same statement as the insert, so two saves never share one.
    const ins = await env.DB.prepare(`insert into email_wording_versions (id, template, version, subject, blocks, status, created_by, created_at)
      select ?1, ?2, coalesce(max(version), 0) + 1, ?3, ?4, 'draft', ?5, ?6 from email_wording_versions where template = ?2`)
      .bind(id, series, w.subject, JSON.stringify(w.blocks), actor.id, now).run();
    if (!ins.meta.changes) return json({ error: 'The draft couldn’t be saved. Try again.' }, 500);
  } catch (e) { if (noTable(e)) return notReady(); throw e; }
  const row = await env.DB.prepare('select version from email_wording_versions where id = ?1').bind(id).first();
  // Which parts differ from what is live now (names only, never the words).
  const live = await liveRow(env, series);
  const was = live ? rowWording(live) : BUILT_IN[series];
  const changed = ['subject', ...BLOCK_KEYS].filter((k) => (k === 'subject' ? w.subject !== was.subject : w.blocks[k] !== was.blocks[k]));
  await audit(env, actor.id, 'email_wording_save', 'Saved draft wording for an onboarding email', series, id, { version: row.version, changed }).run();
  return json({ ok: true, version: { id, version: row.version, ...w, createdAt: now } });
}

async function versionFor(env, series, versionId) {
  if (!UUID.test(String(versionId ?? ''))) return null;
  return env.DB.prepare('select * from email_wording_versions where id = ?1 and template = ?2').bind(versionId, series).first();
}

/** POST /admin/onboarding/email/wording/approve { email, versionId }: "Approve and use". */
async function approveWording({ env, actor, request }) {
  const g = await guard(env, actor, request);
  if (g.res) return g.res;
  const series = seriesOf(g.body.email);
  if (!WORDING_FIELDS[series]) return notEditable();
  let v;
  try { v = await versionFor(env, series, g.body.versionId); } catch (e) { if (noTable(e)) return notReady(); throw e; }
  if (!v) return json({ error: 'That version can’t be found.' }, 404);
  if (v.status !== 'draft') return json({ error: 'That version was already approved. Restore it to use it again.', code: 'not_draft' }, 409);
  // Checked again: a draft kept from before a rule changed must still pass.
  const problems = validateWording(series, v.subject, parseBlocks(v.blocks));
  if (problems.length) return json({ error: 'Some of the words can’t be used. Edit them first.', code: 'invalid', problems }, 400);
  if (missingLinks(rowWording(v), wordingLinks(env)).length) return json(LINK_NOT_SET, 409);
  const before = await liveRow(env, series);
  const now = nowIso();
  const r = await env.DB.prepare(`update email_wording_versions set status = 'approved', approved_by = ?2, approved_at = ?3
    where id = ?1 and status = 'draft'`).bind(v.id, actor.id, now).run();
  if (!r.meta.changes) return json({ error: 'That version was already approved.', code: 'not_draft' }, 409);
  await audit(env, actor.id, 'email_wording_approve', 'Approved new wording for an onboarding email (now used for every send)', series, v.id,
    { version: v.version, previous: before?.version ?? 0 }).run();
  return json({ ok: true, live: { ...rowWording(v), approvedAt: now } });
}

/** POST /admin/onboarding/email/wording/restore { email, versionId }: a new draft with that version's words. */
async function restoreWording({ env, actor, request }) {
  const g = await guard(env, actor, request);
  if (g.res) return g.res;
  const series = seriesOf(g.body.email);
  if (!WORDING_FIELDS[series]) return notEditable();
  let from;
  if (g.body.versionId === 'built-in') from = { version: 0, subject: BUILT_IN[series].subject, blocks: JSON.stringify(BUILT_IN[series].blocks) };
  else {
    try { from = await versionFor(env, series, g.body.versionId); } catch (e) { if (noTable(e)) return notReady(); throw e; }
  }
  if (!from) return json({ error: 'That version can’t be found.' }, 404);
  const id = crypto.randomUUID();
  const now = nowIso();
  try {
    await env.DB.prepare(`insert into email_wording_versions (id, template, version, subject, blocks, status, restored_from, created_by, created_at)
      select ?1, ?2, coalesce(max(version), 0) + 1, ?3, ?4, 'draft', ?5, ?6, ?7 from email_wording_versions where template = ?2`)
      .bind(id, series, from.subject, from.blocks, from.version, actor.id, now).run();
  } catch (e) { if (noTable(e)) return notReady(); throw e; }
  const row = await env.DB.prepare('select version from email_wording_versions where id = ?1').bind(id).first();
  await audit(env, actor.id, 'email_wording_restore', 'Restored earlier wording for an onboarding email as a draft', series, id,
    { version: row.version, from: from.version }).run();
  return json({ ok: true, version: { id, version: row.version, subject: from.subject, blocks: parseBlocks(from.blocks), restoredFrom: from.version, createdAt: now } });
}

/** One version's words, for the preview of a draft or an older version (side-by-side before and after). */
export async function wordingVersion(env, series, versionId) {
  if (versionId === 'built-in') return { id: null, version: 0, ...BUILT_IN[series] };
  try {
    const v = await versionFor(env, series, versionId);
    return v ? rowWording(v) : undefined;
  } catch (e) { if (noTable(e)) return undefined; throw e; }
}

export const emailWordingRoutes = [
  // Part of email_send_controls: 404 module_off while its switch is off or its row is missing (SEEDED_OFF).
  { method: 'GET', path: '/admin/onboarding/email/wording', module: 'email_send_controls', allow: anyone, handler: getWording },
  { method: 'POST', path: '/admin/onboarding/email/wording', module: 'email_send_controls', allow: anyone, handler: saveWording },
  { method: 'POST', path: '/admin/onboarding/email/wording/approve', module: 'email_send_controls', allow: anyone, handler: approveWording },
  { method: 'POST', path: '/admin/onboarding/email/wording/restore', module: 'email_send_controls', allow: anyone, handler: restoreWording },
];
