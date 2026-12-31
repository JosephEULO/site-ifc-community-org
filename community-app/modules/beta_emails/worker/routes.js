// Pilot emails as drafts (beta_emails, docs/beta/BETA-PROGRAM.md build step 9; owner Dec 30, 2026: "Start building").
// The Founding series (2 to 7), the emails that go when something happens (A to D), the Pilot Member series (B0 to B7) and
// the phase starts (P2 to P4), each with proposed words (words.js) the Super Admin reads, edits and approves in
// Admin › Pilot emails. Switch beta_emails, off to start (a missing row reads off, no migration: the versions live in
// email_wording_versions from migration 0073, under the template name "beta:<id>", so they never mix with the invite's).
//
// Approving words sends nothing. The one way any of these emails goes out is send.js: only email 7, only its approved
// words, only to Founding Members, once each, only when the Super Admin presses Send, and only while its own switch,
// beta_email_send, is on too (owner Dec 30, 2026: "Build sending for it"). Every other email here stays a draft.
//
// Only the Super Admin; every route answers 404 module_off while the switch is off (read strictly here, as moduleGate lets
// the team through switched-off modules), and 409 not_ready before migration 0073.
//   GET  /m/beta-emails                         every email: group, name, when, who, and where its words stand
//   GET  /m/beta-emails/email?id=B3             one email: its fields, the proposed words, the approved version, the
//                                                   draft waiting and every version with who saved and approved it, when
//   POST /m/beta-emails/save     { id, subject, blocks }    a new DRAFT (checked); nothing is approved or sent
//   POST /m/beta-emails/approve  { id, versionId }          that draft is approved; 'proposed' approves the proposed
//                                                               words as they are (a new approved version)
//   POST /m/beta-emails/restore  { id, versionId }          a new draft with an older version's (or 'proposed') words
//   GET  /m/beta-emails/preview?id=&version=    the email drawn in the branded layout with made-up numbers and every
//                                                   link turned off; version: a version id or 'proposed'; left out, the
//                                                   approved words, else the proposed ones
// Every save, approval and restore is audited (ids, version numbers and field names only, never the words).
import {
  superAdmin, json, readJson, nowIso, auditStatement, kitModuleOn, brandedEmail, emailSignature, trimSlash, DEFAULT_SIGNATURE, httpsUrl, signatureAreaOptions,
} from '../../../cloudflare/data/src/public.js';
import { BETA_EMAILS, BETA_GROUPS, BETA_LINK_WORDS, BETA_PLACEHOLDERS, BETA_REASONS, SAMPLE_VALUES } from './words.js';
import { sendRoutes } from './send.js';

const ID = 'beta_emails';
/** The Kindness Code page (public), as the invite's wording editor links it. */
export const KINDNESS_CODE_URL = 'https://www.theindiefilmcollective.org/kindness-code';
/** The text blocks every email has, after the subject. */
export const BLOCK_KEYS = ['heading', 'greeting', 'body', 'button', 'small'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isSuperAdmin = (actor) => actor.signedIn && actor.role === 'super_admin';
const BY_ID = new Map(BETA_EMAILS.map((m) => [m.id, m]));
/** The template name an email's versions are kept under (never the bare id: '2' to 'C' are the onboarding series). */
export const templateOf = (id) => `beta:${id}`;
export const betaEmail = (id) => BY_ID.get(String(id ?? '')) ?? null;

/**
 * The editable parts of one email, in order, with the placeholders each may use and must keep: the same limits as the
 * invite's wording editor. The greeting keeps {{first_name}}; a join-link email's small print keeps {{link_days}}.
 */
export function betaFields(m) {
  const vars = ['first_name', ...m.vars];
  return [
    { key: 'subject', max: 150, multiline: false, allowed: vars, required: [] },
    { key: 'heading', max: 120, multiline: false, allowed: vars, required: [] },
    { key: 'greeting', max: 120, multiline: false, allowed: ['first_name'], required: ['first_name'] },
    { key: 'body', max: 1500, multiline: true, allowed: [...vars, ...m.links], required: [] },
    { key: 'button', max: 40, multiline: false, allowed: [], required: [] },
    { key: 'small', max: 600, multiline: true, allowed: [...vars, ...m.links], required: m.button === 'join_link' ? ['link_days'] : [] },
  ];
}

// The invite's wording editor's checks (cloudflare/data/src/modules/emailWording.js validateWording), the same rules here.
// Spaces inside the braces are fine, a new line isn't.
const TOKEN = /\{\{[^\S\r\n]*([^{}]*?)[^\S\r\n]*\}\}/g;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;
const LINKISH = /(https?:\/\/|www\.|mailto:|javascript:|data:)/i;

/**
 * Checks one email's words. Answers a list of problems, each { field, code, placeholder?, max? }: missing, too_long,
 * new_line, bad_characters, link, unknown_placeholder, broken_placeholder, required_placeholder, not_editable. An empty
 * list means the words can be saved.
 */
export function validateBetaWording(id, subject, blocks) {
  const m = betaEmail(id);
  if (!m) return [{ field: 'email', code: 'not_editable' }];
  const fields = betaFields(m);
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
    for (const x of v.matchAll(TOKEN)) {
      const name = x[1];
      if (!f.allowed.includes(name)) problems.push({ field: f.key, code: 'unknown_placeholder', placeholder: name.slice(0, 40) });
      else used.add(name);
    }
    // Braces left over once the real placeholders are taken out: "{first_name}", "{{first_name}" or a stray "}}".
    if (/[{}]/.test(v.replace(TOKEN, ''))) problems.push({ field: f.key, code: 'broken_placeholder' });
    for (const need of f.required) if (!used.has(need)) problems.push({ field: f.key, code: 'required_placeholder', placeholder: need });
  }
  for (const k of Object.keys(values)) if (!fields.some((f) => f.key === k)) problems.push({ field: k.slice(0, 40), code: 'not_editable' });
  return problems;
}

/** The words cleaned for keeping: trimmed, Windows line ends made plain, only the editable parts. */
function clean(subject, blocks) {
  const out = {};
  for (const k of BLOCK_KEYS) out[k] = String(blocks[k]).trim().replace(/\r\n?/g, '\n');
  return { subject: String(subject).trim().replace(/\s+/g, ' '), blocks: out };
}

/** Each link placeholder's address ('' when it isn't set). The WhatsApp invites come only from the Worker's settings. */
export function betaLinks(env) {
  return { whatsapp_link: httpsUrl(env?.WHATSAPP_FOUNDING_URL), whatsapp_beta_link: httpsUrl(env?.WHATSAPP_BETA_URL), kindness_code_link: KINDNESS_CODE_URL };
}
const LINK_TOKEN = /\{\{[^\S\r\n]*(whatsapp_link|whatsapp_beta_link|kindness_code_link)[^\S\r\n]*\}\}/g;
/** The link placeholders these words use whose address isn't set (shown as a warning; nothing is sent from here). */
export function betaMissingLinks(w, links) {
  const used = [...Object.values(w?.blocks ?? {}).join('\n').matchAll(LINK_TOKEN)].map((x) => x[1]);
  return [...new Set(used)].filter((k) => !links?.[k]);
}

/**
 * The words with their placeholders filled. A first name that's missing takes its space with it ("Hi {{first_name}},"
 * reads "Hi,"). Values are plain text (the layout escapes everything); braces are taken out of every value, so a name
 * like "{{whatsapp_link}}" can never become a link. The link placeholders stay for the drawing step.
 */
export function fillBetaWording(w, values = {}) {
  const v = Object.fromEntries(Object.entries(values).map(([k, x]) => [k, String(x ?? '').replace(/[{}]/g, '').trim().slice(0, 60)]));
  const fill = (s) => String(s ?? '')
    .replace(v.first_name ? /\{\{\s*first_name\s*\}\}/g : /\s*\{\{\s*first_name\s*\}\}/g, v.first_name ?? '')
    .replace(/\{\{\s*(points|points_total|points_to_next|step|months|level|link_days)\s*\}\}/g, (_, k) => v[k] ?? '');
  const blocks = {};
  for (const [k, x] of Object.entries(w.blocks ?? {})) blocks[k] = fill(x);
  return { subject: fill(w.subject).replace(/^\s+/, ''), blocks };
}

// The same way the invite's body is split into blocks (senders.js bodyBlocks); here to keep this module free of senders.js.
const TITLE = /^\*[^*\n]+\*$/, STEP = /^\d{1,2}\.\s+/, BULLET = /^[•-]\s+/;
function bodyBlocks(body) {
  const kind = (l) => (TITLE.test(l) ? 'h2' : STEP.test(l) ? 'steps' : BULLET.test(l) ? 'bullets' : 'p');
  const out = [];
  for (const raw of String(body).split('\n')) {
    const l = raw.trim(), k = l ? kind(l) : 'gap', last = out.at(-1);
    if (k === 'steps' || k === 'bullets') { const t = l.replace(k === 'steps' ? STEP : BULLET, ''); if (last?.k === k) last.v.push(t); else out.push({ k, v: [t] }); }
    else if (k === 'p' && last?.k === 'p') last.v += `\n${l}`;
    else out.push({ k, v: k === 'h2' ? l.slice(1, -1) : l });
  }
  return out.filter((b) => b.k !== 'gap').map((b) => (b.k === 'p' ? (/\*[^*\n]+\*/.test(b.v) ? { gold: b.v } : { p: b.v }) : { [b.k]: b.v }));
}
const plain = (t) => String(t).replace(/\*([^*\n]+)\*/g, '$1');
const escAll = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/**
 * One email drawn in the branded layout. opts: { values (placeholders), siteUrl, signature, area, links, buttonHref }.
 * The button goes to the email's own page on the site (or buttonHref, the join link made at send time). Answers
 * { subject, html, text }. Every word is escaped by the layout; the link placeholders are drawn last.
 */
export function renderBetaEmail(id, wording, opts = {}) {
  const m = betaEmail(id);
  if (!m) throw new Error('unknown pilot email');
  const w = fillBetaWording(wording, opts.values ?? {});
  const site = trimSlash(opts.siteUrl ?? 'https://community.theindiefilmcollective.org');
  const href = m.button === 'join_link' ? (opts.buttonHref ?? `${site}/join`) : `${site}${m.button}`;
  const e = brandedEmail({ lang: 'en', siteUrl: site, subject: w.subject, heading: w.blocks.heading, preheader: plain(w.blocks.body).replace(LINK_TOKEN, (_, k) => BETA_LINK_WORDS[k]).split('\n')[0],
    blocks: [{ p: w.blocks.greeting }, ...bodyBlocks(w.blocks.body), { button: { href, label: w.blocks.button } }, { small: w.blocks.small }],
    signature: opts.signature ?? DEFAULT_SIGNATURE, area: opts.area,
    footer: { note: BETA_REASONS[m.reason] ?? BETA_REASONS.pilot, settingsUrl: `${site}/settings`, ...(opts.unsubscribeUrl ? { unsubscribeUrl: opts.unsubscribeUrl } : {}) } });
  const links = opts.links ?? {};
  const html = e.html.replace(LINK_TOKEN, (_, k) => (links[k]
    ? `<a href="${escAll(links[k])}" target="_blank" rel="noopener" style="color:#fcc01a;text-decoration:underline">${escAll(BETA_LINK_WORDS[k])}</a>` : escAll(BETA_LINK_WORDS[k])));
  const text = e.text.replace(LINK_TOKEN, (_, k) => BETA_LINK_WORDS[k] + (links[k] ? ` (${links[k]})` : ''));
  return { subject: e.subject ?? w.subject, html, text };
}

/** The switch, strictly: its row must exist and say on, and so must its parent's (Onboarding). */
export const betaEmailsOn = (env) => kitModuleOn(env, ID);

const noTable = (e) => /no such table/i.test(String(e?.message ?? e));
const parseBlocks = (s) => { try { const v = JSON.parse(s); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };
const rowWording = (r) => ({ id: r.id, version: r.version, subject: r.subject, blocks: parseBlocks(r.blocks) });

async function approvedRow(env, id) {
  return env.DB.prepare(`select * from email_wording_versions where template = ?1 and status = 'approved'
    order by approved_at desc, version desc limit 1`).bind(templateOf(id)).first();
}

/**
 * The words a future send of this email must use: its latest APPROVED version, or null (never the proposed words). Null
 * too while the switch is off and before migration 0073.
 */
export async function approvedBetaWording(env, id) {
  if (!betaEmail(id)) return null;
  try {
    if (!(await betaEmailsOn(env))) return null;
    const r = await approvedRow(env, id);
    return r ? rowWording(r) : null;
  } catch (e) { if (noTable(e)) return null; throw e; }
}

async function versionList(env, id) {
  const { results } = await env.DB.prepare(`select v.id, v.version, v.status, v.restored_from, v.created_at, v.approved_at,
      c.display_name as created_name, a.display_name as approved_name
    from email_wording_versions v left join profiles c on c.id = v.created_by left join profiles a on a.id = v.approved_by
    where v.template = ?1 order by v.version desc limit 100`).bind(templateOf(id)).all();
  return results;
}

/** Where an email's words stand: proposed (nothing saved), draft, approved, or approved with a newer draft waiting. */
const standing = (approved, draft) => (approved ? (draft ? 'approved_draft_waiting' : 'approved') : draft ? 'draft' : 'proposed');

async function emailView(env, m) {
  const approved = await approvedRow(env, m.id);
  const versions = await versionList(env, m.id);
  const newest = versions[0] && versions[0].status === 'draft' && versions[0].version > (approved?.version ?? 0) ? versions[0] : null;
  const draft = newest ? await env.DB.prepare('select * from email_wording_versions where id = ?1').bind(newest.id).first() : null;
  const shown = draft ? rowWording(draft) : approved ? rowWording(approved) : m.words;
  return {
    ...about(m), status: standing(approved, draft), sendable: false,
    fields: betaFields(m), placeholders: Object.fromEntries(betaFields(m).flatMap((f) => f.allowed).map((p) => [p, BETA_PLACEHOLDERS[p]])),
    proposed: { subject: m.words.subject, blocks: { ...m.words.blocks } },
    approved: approved ? { ...rowWording(approved), approvedAt: approved.approved_at } : null,
    draft: draft ? { ...rowWording(draft), createdAt: draft.created_at, restoredFrom: draft.restored_from ?? null } : null,
    missingLinks: betaMissingLinks(shown, betaLinks(env)),
    versions: versions.map((v) => ({
      id: v.id, version: v.version, status: v.status, approved: Boolean(approved) && v.id === approved.id, restoredFrom: v.restored_from ?? null,
      createdBy: v.created_name ?? null, createdAt: v.created_at, approvedBy: v.approved_name ?? null, approvedAt: v.approved_at ?? null,
    })),
  };
}
const about = (m) => ({ id: m.id, group: m.group, name: m.name, when: m.when, who: m.who, sentBy: m.sentBy ?? 'community', button: m.button });

async function guard(env, actor, request, { body = true } = {}) {
  if (!actor.signedIn) return { res: json({ error: 'Sign in first.' }, 401) };
  // View as shows the site as a plain member, so nothing here opens for it (the route policy refuses it too).
  if (actor.viewAs) return { res: json({ error: 'Exit View as first.' }, 403) };
  if (!isSuperAdmin(actor)) return { res: json({ error: 'Only the Super Admin can do this.' }, 403) };
  if (!(await betaEmailsOn(env))) return { res: json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404) };
  if (!body) return { body: {} };
  try { return { body: (await readJson(request, 32 * 1024)) ?? {} }; } catch { return { res: json({ error: 'That request can’t be read.' }, 400) }; }
}
const notReady = () => json({ error: 'Pilot emails aren’t ready yet (the wording database update hasn’t run).', code: 'not_ready' }, 409);
const unknown = () => json({ error: 'That email doesn’t exist.', code: 'not_editable' }, 400);
const audit = (env, actorId, action, summary, id, target, detail) =>
  auditStatement(env, actorId, 'onboarding', summary, { action: `onboarding.${action}`, kind: 'beta_email', target, detail: { email: id, ...detail } });

async function insertVersion(env, id, subject, blocksJson, status, actorId, { restoredFrom = null } = {}) {
  const vid = crypto.randomUUID();
  const now = nowIso();
  // The next number for this email, taken in the same statement as the insert, so two saves never share one.
  const ins = await env.DB.prepare(`insert into email_wording_versions (id, template, version, subject, blocks, status, restored_from, created_by, created_at, approved_by, approved_at)
    select ?1, ?2, coalesce(max(version), 0) + 1, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10 from email_wording_versions where template = ?2`)
    .bind(vid, templateOf(id), subject, blocksJson, status, restoredFrom, actorId, now, status === 'approved' ? actorId : null, status === 'approved' ? now : null).run();
  if (!ins.meta.changes) return null;
  const row = await env.DB.prepare('select version from email_wording_versions where id = ?1').bind(vid).first();
  return { id: vid, version: row.version, createdAt: now };
}

/** GET /m/beta-emails */
async function listEmails({ env, actor, request }) {
  const g = await guard(env, actor, request, { body: false });
  if (g.res) return g.res;
  let rows;
  try {
    ({ results: rows } = await env.DB.prepare(`select template, version, status, approved_at from email_wording_versions where template like 'beta:%'`).all());
  } catch (e) { if (noTable(e)) return notReady(); throw e; }
  const emails = BETA_EMAILS.map((m) => {
    const mine = rows.filter((r) => r.template === templateOf(m.id));
    const approved = mine.filter((r) => r.status === 'approved').sort((a, b) => String(b.approved_at).localeCompare(String(a.approved_at)) || b.version - a.version)[0] ?? null;
    const newest = mine.sort((a, b) => b.version - a.version)[0];
    const draft = newest && newest.status === 'draft' && newest.version > (approved?.version ?? 0) ? newest : null;
    return { ...about(m), status: standing(approved, draft), approvedVersion: approved?.version ?? null, draftVersion: draft?.version ?? null, sendable: false };
  });
  return json({ ok: true, groups: BETA_GROUPS, emails });
}

/** GET /m/beta-emails/email?id= */
async function getEmail({ env, actor, request }) {
  const g = await guard(env, actor, request, { body: false });
  if (g.res) return g.res;
  const m = betaEmail(new URL(request.url).searchParams.get('id'));
  if (!m) return unknown();
  try { return json({ ok: true, email: await emailView(env, m) }); } catch (e) { if (noTable(e)) return notReady(); throw e; }
}

/** POST /m/beta-emails/save { id, subject, blocks }: a new draft version. */
async function saveEmail({ env, actor, request }) {
  const g = await guard(env, actor, request);
  if (g.res) return g.res;
  const m = betaEmail(g.body.id);
  if (!m) return unknown();
  const problems = validateBetaWording(m.id, g.body.subject, g.body.blocks);
  if (problems.length) return json({ error: 'Some of the words can’t be saved. Fix the marked parts.', code: 'invalid', problems }, 400);
  const w = clean(g.body.subject, g.body.blocks);
  let v;
  try { v = await insertVersion(env, m.id, w.subject, JSON.stringify(w.blocks), 'draft', actor.id); } catch (e) { if (noTable(e)) return notReady(); throw e; }
  if (!v) return json({ error: 'The draft couldn’t be saved. Try again.' }, 500);
  const approved = await approvedRow(env, m.id);
  const was = approved ? rowWording(approved) : m.words;
  const changed = ['subject', ...BLOCK_KEYS].filter((k) => (k === 'subject' ? w.subject !== was.subject : w.blocks[k] !== was.blocks[k]));
  await audit(env, actor.id, 'beta_email_save', 'Saved draft words for a pilot email (nothing is sent)', m.id, v.id, { version: v.version, changed }).run();
  return json({ ok: true, version: { ...v, ...w } });
}

async function versionFor(env, id, versionId) {
  if (!UUID.test(String(versionId ?? ''))) return null;
  return env.DB.prepare('select * from email_wording_versions where id = ?1 and template = ?2').bind(versionId, templateOf(id)).first();
}

/** POST /m/beta-emails/approve { id, versionId }: that draft (or 'proposed', the proposed words) is approved. */
async function approveEmail({ env, actor, request }) {
  const g = await guard(env, actor, request);
  if (g.res) return g.res;
  const m = betaEmail(g.body.id);
  if (!m) return unknown();
  let before;
  try { before = await approvedRow(env, m.id); } catch (e) { if (noTable(e)) return notReady(); throw e; }
  if (g.body.versionId === 'proposed') {
    // The proposed words as they are: checked like any draft, then kept as a new approved version.
    const problems = validateBetaWording(m.id, m.words.subject, m.words.blocks);
    if (problems.length) return json({ error: 'Some of the words can’t be used. Edit them first.', code: 'invalid', problems }, 400);
    const v = await insertVersion(env, m.id, m.words.subject, JSON.stringify(m.words.blocks), 'approved', actor.id, { restoredFrom: 0 });
    if (!v) return json({ error: 'The words couldn’t be approved. Try again.' }, 500);
    await audit(env, actor.id, 'beta_email_approve', 'Approved the proposed words for a pilot email (nothing is sent)', m.id, v.id, { version: v.version, previous: before?.version ?? 0, proposed: true }).run();
    return json({ ok: true, approved: { id: v.id, version: v.version, ...m.words } });
  }
  const v = await versionFor(env, m.id, g.body.versionId);
  if (!v) return json({ error: 'That version can’t be found.' }, 404);
  if (v.status !== 'draft') return json({ error: 'That version was already approved. Restore it to use it again.', code: 'not_draft' }, 409);
  // Checked again: a draft kept from before a rule changed must still pass.
  const problems = validateBetaWording(m.id, v.subject, parseBlocks(v.blocks));
  if (problems.length) return json({ error: 'Some of the words can’t be used. Edit them first.', code: 'invalid', problems }, 400);
  const now = nowIso();
  const r = await env.DB.prepare(`update email_wording_versions set status = 'approved', approved_by = ?2, approved_at = ?3
    where id = ?1 and status = 'draft'`).bind(v.id, actor.id, now).run();
  if (!r.meta.changes) return json({ error: 'That version was already approved.', code: 'not_draft' }, 409);
  await audit(env, actor.id, 'beta_email_approve', 'Approved draft words for a pilot email (nothing is sent)', m.id, v.id, { version: v.version, previous: before?.version ?? 0 }).run();
  return json({ ok: true, approved: { ...rowWording(v), approvedAt: now } });
}

/** POST /m/beta-emails/restore { id, versionId }: a new draft with that version's (or the proposed) words. */
async function restoreEmail({ env, actor, request }) {
  const g = await guard(env, actor, request);
  if (g.res) return g.res;
  const m = betaEmail(g.body.id);
  if (!m) return unknown();
  let from;
  if (g.body.versionId === 'proposed') from = { version: 0, subject: m.words.subject, blocks: JSON.stringify(m.words.blocks) };
  else { try { from = await versionFor(env, m.id, g.body.versionId); } catch (e) { if (noTable(e)) return notReady(); throw e; } }
  if (!from) return json({ error: 'That version can’t be found.' }, 404);
  let v;
  try { v = await insertVersion(env, m.id, from.subject, from.blocks, 'draft', actor.id, { restoredFrom: from.version }); } catch (e) { if (noTable(e)) return notReady(); throw e; }
  if (!v) return json({ error: 'That version couldn’t be restored. Try again.' }, 500);
  await audit(env, actor.id, 'beta_email_restore', 'Restored earlier words for a pilot email as a draft', m.id, v.id, { version: v.version, from: from.version }).run();
  return json({ ok: true, version: { ...v, subject: from.subject, blocks: parseBlocks(from.blocks), restoredFrom: from.version } });
}

/** Every link in a preview made inert: it goes nowhere (the same as the invite's preview, emailSendControls.js). */
const inert = (html) => String(html).replace(/<a\b([^>]*?)\shref\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '<a$1 href="#" aria-disabled="true" data-preview-inert="true"');

/** GET /m/beta-emails/preview?id=&version= */
const siteOf = (env) => String(env.APP_ORIGIN || 'https://community.theindiefilmcollective.org').split(',')[0].trim().replace(/\/+$/, '');

async function previewEmail({ env, actor, request }) {
  const g = await guard(env, actor, request, { body: false });
  if (g.res) return g.res;
  const q = new URL(request.url).searchParams;
  const m = betaEmail(q.get('id'));
  if (!m) return unknown();
  const asked = q.get('version');
  let wording; let which;
  try {
    if (asked === 'proposed') { wording = m.words; which = { id: null, version: 0, status: 'proposed' }; }
    else if (asked) {
      const v = await versionFor(env, m.id, asked);
      if (!v) return json({ error: 'That version can’t be found.' }, 404);
      wording = rowWording(v); which = { id: v.id, version: v.version, status: v.status };
    } else {
      const a = await approvedRow(env, m.id);
      wording = a ? rowWording(a) : m.words; which = a ? { id: a.id, version: a.version, status: 'approved' } : { id: null, version: 0, status: 'proposed' };
    }
  } catch (e) { if (noTable(e)) return notReady(); throw e; }
  const site = siteOf(env);
  const e = renderBetaEmail(m.id, wording, { values: SAMPLE_VALUES, siteUrl: site, signature: await emailSignature(env), area: signatureAreaOptions(env),
    links: betaLinks(env), buttonHref: 'https://preview.invalid/join' });
  const text = String(e.text).replace(/https?:\/\/[^\s)]+/g, '[link turned off in the preview]');
  return json({ ok: true, id: m.id, subject: e.subject, html: inert(e.html), text, wording: which, sample: SAMPLE_VALUES, missingLinks: betaMissingLinks(wording, betaLinks(env)) });
}

export const routes = [
  // module beta_emails: a missing row reads off (moduleGate.js SEEDED_OFF); the handlers read the switch strictly too.
  { method: 'GET', path: '/m/beta-emails', module: ID, allow: superAdmin, handler: listEmails },
  { method: 'GET', path: '/m/beta-emails/email', module: ID, allow: superAdmin, handler: getEmail },
  { method: 'POST', path: '/m/beta-emails/save', module: ID, allow: superAdmin, handler: saveEmail },
  { method: 'POST', path: '/m/beta-emails/approve', module: ID, allow: superAdmin, handler: approveEmail },
  { method: 'POST', path: '/m/beta-emails/restore', module: ID, allow: superAdmin, handler: restoreEmail },
  { method: 'GET', path: '/m/beta-emails/preview', module: ID, allow: superAdmin, handler: previewEmail },
  // Sending email 7 (send.js): also behind its own switch, beta_email_send, read strictly in the handlers.
  ...sendRoutes(superAdmin, { guard, betaEmail, approvedRow, rowWording, validateBetaWording, betaLinks, betaMissingLinks, renderBetaEmail, siteOf }),
];
