// Report a bug (upgrade) and Suggest a feature (owner, Dec 2026; migrations/0055_feedback_forms.sql). Two switches, both
// off to start; a missing row reads as off.
//
// bug_report_v2: the Report a Bug form gains a category, a severity and up to five attachments (screenshots as private
// post images; PDFs, text and log files and short video clips in the private feedback-files bucket). The team triages
// each report: confirmed, duplicate (of another report), not a bug, or spam; every triage is in the audit log. When the
// team marks a report fixed, its reporter gets a notification (support.js setBugStatus, while bug_report_v2 is on).
//
// feature_suggestions: members post ideas (an area, a title, what and why, attachments) on a board everyone signed in
// can read; members upvote other members' ideas (never their own); the team sets each idea's status (New, Under review,
// Planned, Building, Done, Not planned) or marks it a duplicate or spam, all audited. The author hears when their idea is
// planned and when it ships.
//
// Moderation reports (reports of posts and members) are separate and unchanged.
import { member, moderator } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { notifyStatements } from '../notify.js';
import { gateOpen } from '../modules.js';
import { btrim, chars } from '../rules/profile.js';
import { accountGone, displayName, queueTeamEmail } from './support.js';
import { bugTriaged, ideaChanged } from './builder.js';
import { BUG_LEVELS, DEVICES } from './betaRules.js';

export const BUG_CATEGORIES = ['broken', 'looks_wrong', 'too_slow', 'account', 'messages', 'other'];
export const BUG_SEVERITIES = ['minor', 'annoying', 'blocks_me'];
export const BUG_TRIAGE = ['confirmed', 'duplicate', 'not_a_bug', 'spam'];
export const IDEA_AREAS = ['feed', 'members', 'messages', 'events', 'projects', 'rooms', 'learning', 'account', 'other'];
export const IDEA_STATUSES = ['new', 'under_review', 'planned', 'building', 'done', 'not_planned'];
export const IDEA_TRIAGE = ['duplicate', 'spam'];
export const MAX_ATTACHMENTS = 5;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const PER_DAY = 10;

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const left = (s, n) => [...String(s ?? '')].slice(0, n).join('');
const text = (v, n) => left(btrim(typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '') : ''), n);
const ago = (ms) => new Date(Date.now() - ms).toISOString();

/** One literal read per switch, so the module-catalog test can see each one is read. */
export const bugReportV2On = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'bug_report_v2'").first())?.enabled === 1 && (await gateOpen(env, 'bug_report_v2'));
export const suggestionsOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'feature_suggestions'").first())?.enabled === 1 && (await gateOpen(env, 'feature_suggestions'));

// Attachments ------------------------------------------------------------------------------------------------------

/** A screenshot: a private post image in the member's own folder, as the media Worker stores it. */
const IMAGE_PATH = /^[0-9a-f-]{36}\/[A-Za-z0-9_-]{8,64}\.(webp|gif|png|jpg|jpeg)$/;
/** A file: {member}/{file}.{pdf,txt,log,mp4,webm,mov} in feedback-files (the media Worker sniffs the bytes too). */
export const FILE_PATH = /^[0-9a-f-]{36}\/[A-Za-z0-9_-]{8,64}\.(pdf|txt|log|mp4|webm|mov)$/;

/** The attachments a member sends, checked: theirs, at most five, each a known kind. Throws the words to show. */
function checkAttachments(actorId, raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error('Those attachments can’t be used.');
  if (raw.length > MAX_ATTACHMENTS) throw new Error(`Add up to ${MAX_ATTACHMENTS} screenshots or files.`);
  const out = [];
  for (const a of raw) {
    const bucket = a?.bucket; const path = a?.path;
    const ok = typeof path === 'string' && path.split('/')[0] === actorId
      && ((bucket === 'post-images' && IMAGE_PATH.test(path)) || (bucket === 'feedback-files' && FILE_PATH.test(path)));
    if (!ok) throw new Error('That attachment isn’t yours.');
    const size = Number(a.size ?? 0);
    if (!Number.isFinite(size) || size < 0 || size > MAX_FILE_BYTES) throw new Error('Files can be up to 10 MB.');
    out.push({ bucket, path, name: text(a.name, 160), mime: text(a.mime, 100), size: Math.round(size) });
  }
  if (new Set(out.map((a) => a.path)).size !== out.length) throw new Error('That attachment isn’t yours.');
  return out;
}
const attachmentStatements = (env, kind, itemId, list, at) => list.map((a, i) => env.DB
  .prepare('insert into feedback_files (id, item_kind, item_id, bucket, path, name, mime, size, position, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)')
  .bind(crypto.randomUUID(), kind, itemId, a.bucket, a.path, a.name, a.mime, a.size, i, at));

async function attachmentsOf(env, kind, ids) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    if (!chunk.length) continue;
    const { results } = await env.DB.prepare(`select item_id, bucket, path, name, mime, size from feedback_files where item_kind = ?1 and item_id in (${chunk.map((_, k) => '?' + (k + 2)).join(',')}) order by position`)
      .bind(kind, ...chunk).all();
    for (const r of results) out.set(r.item_id, [...(out.get(r.item_id) ?? []), { bucket: r.bucket, path: r.path, name: r.name, mime: r.mime, size: r.size }]);
  }
  return out;
}

/** Whether a stored file belongs to a bug report or an idea (the media rules let the team read these). */
// Before migration 0055 there is no feedback_files table, so no file is one (the media rules then try the next owner).
export async function isFeedbackFile(env, bucket, path) {
  try {
    return Boolean(await env.DB.prepare('select 1 from feedback_files where bucket = ?1 and path = ?2').bind(bucket, path).first());
  } catch (e) {
    if (/no such table: feedback_files/.test(String(e?.message ?? e))) return false;
    throw e;
  }
}

// Bug reports -----------------------------------------------------------------------------------------------------

/**
 * POST /feedback/bugs (signed in, bug_report_v2 on): { category, severity, what_happened, where_seen, device, steps,
 * attachments }. The same bug report the old form files (it lands in the Support inbox and emails the team), with the
 * new parts. Ten reports a day per member, counted with the old form's. Answers { id }.
 */
async function fileBug({ env, actor, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  if (!(await bugReportV2On(env))) return refused('The new bug report form is switched off right now.');
  if (await accountGone(env, actor.id)) return refused('This account was deleted.');
  const b = await readJson(request, 64 * 1024);
  if (!BUG_CATEGORIES.includes(b.category)) return refused('Choose what kind of problem it is.');
  if (!BUG_SEVERITIES.includes(b.severity)) return refused('Choose how much it gets in your way.');
  const what = text(b.what_happened, 2000);
  if (chars(what) === 0) return refused('Say what happened.');
  let files;
  try { files = checkAttachments(actor.id, b.attachments); } catch (e) { return refused(e.message); }
  const today = await env.DB.prepare('select count(*) as n from bug_reports where reporter_id = ?1 and created_at > ?2').bind(actor.id, ago(86400e3)).first();
  if (today.n >= PER_DAY) return refused('You’ve sent a lot of bug reports today. Thank you! Please add to one of them in a support chat.');
  const id = crypto.randomUUID();
  const at = nowIso();
  const where = text(b.where_seen, 300);
  await env.DB.batch([
    env.DB.prepare(`insert into bug_reports (id, reporter_id, conversation_id, what_happened, where_seen, device, steps, screenshot, filed_by_helper, created_at, updated_at, category, severity)
      values (?1, ?2, null, ?3, ?4, ?5, ?6, null, 0, ?7, ?7, ?8, ?9)`).bind(id, actor.id, what, where, text(b.device, 300), text(b.steps, 2000), at, b.category, b.severity),
    ...attachmentStatements(env, 'bug', id, files, at),
    queueTeamEmail(env, 'bug_report', { reporterName: await displayName(env, actor.id), what: left(what, 300), whereSeen: where }, at),
  ]);
  return json({ id });
}

/**
 * A bug report filed from words a member already wrote elsewhere on the site (the /changelog's ⚠ Report as bug, module
 * changelog_comments): the same report Report a bug files, in the Support inbox and emailed to the team, within the same
 * ten a day. No category or severity (the team adds them when triaging). Answers { id } or { error } with the words to show.
 */
export async function fileBugFromText(env, actorId, { what, where = '' }) {
  if (await accountGone(env, actorId)) return { error: 'This account was deleted.' };
  const body = text(what, 2000);
  if (chars(body) === 0) return { error: 'Say what happened.' };
  const today = await env.DB.prepare('select count(*) as n from bug_reports where reporter_id = ?1 and created_at > ?2').bind(actorId, ago(86400e3)).first();
  if (today.n >= PER_DAY) return { error: 'You’ve sent a lot of bug reports today. Thank you! Please add to one of them in a support chat.' };
  const id = crypto.randomUUID();
  const at = nowIso();
  const place = text(where, 300);
  await env.DB.batch([
    env.DB.prepare(`insert into bug_reports (id, reporter_id, conversation_id, what_happened, where_seen, device, steps, screenshot, filed_by_helper, created_at, updated_at)
      values (?1, ?2, null, ?3, ?4, '', '', null, 0, ?5, ?5)`).bind(id, actorId, body, place, at),
    queueTeamEmail(env, 'bug_report', { reporterName: await displayName(env, actorId), what: left(body, 300), whereSeen: place }, at),
  ]);
  return { id };
}

const bugOut = (r, names, files) => ({
  id: r.id, reporter_id: r.reporter_id, reporter_name: r.reporter_id ? names.get(r.reporter_id) ?? null : null,
  what_happened: r.what_happened, where_seen: r.where_seen, device: r.device, steps: r.steps, status: r.status, staff_note: r.staff_note,
  category: r.category, severity: r.severity, triage: r.triage, duplicate_of: r.duplicate_of, triaged_at: r.triaged_at,
  confirmed_level: r.confirmed_level ?? null, device_class: r.device_class ?? null,
  created_at: r.created_at, attachments: files.get(r.id) ?? [],
});

async function namesOf(env, ids) {
  const out = new Map();
  const uniq = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < uniq.length; i += 90) {
    const chunk = uniq.slice(i, i + 90);
    const { results } = await env.DB.prepare(`select id, display_name from profiles where id in (${chunk.map((_, k) => '?' + (k + 1)).join(',')})`).bind(...chunk).all();
    for (const r of results) out.set(r.id, r.display_name);
  }
  return out;
}

/** GET /feedback/bugs (the team): every bug report, newest first (200), with category, severity, triage, attachments. */
async function listBugs({ env }) {
  const { results } = await env.DB.prepare('select * from bug_reports order by created_at desc limit 200').all();
  const [names, files] = await Promise.all([namesOf(env, results.map((r) => r.reporter_id)), attachmentsOf(env, 'bug', results.map((r) => r.id))]);
  return json(results.map((r) => bugOut(r, names, files)));
}

/**
 * POST /feedback/bugs/:id/triage (the team, bug_report_v2 on): { triage, duplicate_of?, helpful?, level?, device? }.
 * confirmed, duplicate (of another report, required), not_a_bug or spam. When confirming, the team can say how serious
 * it is (level: minor, major or critical) and which kind of device it was found on (device: desktop, tablet or mobile);
 * both set Beta points (switch beta_points). Audited with before and after. Answers the report.
 */
async function triageBug({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  if (!(await bugReportV2On(env))) return refused('The new bug report form is switched off right now.');
  const b = await readJson(request);
  if (!BUG_TRIAGE.includes(b.triage)) return refused('Choose confirmed, duplicate, not a bug or spam.');
  if (b.level !== undefined && b.level !== null && !BUG_LEVELS.includes(b.level)) return refused('Choose minor, major or critical.');
  if (b.device !== undefined && b.device !== null && !DEVICES.includes(b.device)) return refused('Choose desktop, tablet or mobile.');
  const bug = isId(params.id) ? await env.DB.prepare('select * from bug_reports where id = ?1').bind(params.id).first() : null;
  if (!bug) return refused('Bug report not found.', 404);
  if (ownItem(actor, bug.reporter_id)) return refused('Someone else on the team needs to review your own report.', 403);
  let dup = null;
  if (b.triage === 'duplicate') {
    dup = isId(b.duplicate_of) && b.duplicate_of !== bug.id ? (await env.DB.prepare('select id from bug_reports where id = ?1').bind(b.duplicate_of).first())?.id ?? null : null;
    if (!dup) return refused('Choose the report this one repeats.');
  }
  const at = nowIso();
  // The team's level only means something for a confirmed bug; the device is kept as given (or as before).
  const level = b.triage === 'confirmed' ? (b.level ?? bug.confirmed_level ?? null) : null;
  const device = b.device ?? bug.device_class ?? null;
  await env.DB.batch([
    env.DB.prepare('update bug_reports set triage = ?2, duplicate_of = ?3, triaged_by = ?4, triaged_at = ?5, updated_at = ?5, confirmed_level = ?6, device_class = ?7 where id = ?1')
      .bind(bug.id, b.triage, dup, actor.id, at, level, device),
    auditStatement(env, actor.id, 'support', `Bug report marked ${b.triage.replace(/_/g, ' ')}`, { kind: 'bug_report', target: bug.id, action: `bug_triage_${b.triage}`,
      before: { triage: bug.triage, duplicate_of: bug.duplicate_of, ...(bug.confirmed_level || bug.device_class ? { level: bug.confirmed_level, device: bug.device_class } : {}) },
      after: { triage: b.triage, duplicate_of: dup, ...(level || device ? { level, device } : {}) } }),
  ]);
  // Beta Builder points (switch beta_builder_scorecard): confirmed earns them, with the team's "helpful" tick; anything else takes them back.
  await bugTriaged(env, { ...bug, duplicate_of: dup, confirmed_level: level, device_class: device }, b.triage, b.helpful === true, actor.id);
  const row = await env.DB.prepare('select * from bug_reports where id = ?1').bind(bug.id).first();
  return json(bugOut(row, await namesOf(env, [row.reporter_id]), await attachmentsOf(env, 'bug', [row.id])));
}

// Ideas -----------------------------------------------------------------------------------------------------------

/** POST /suggestions (signed in, feature_suggestions on): { area, title, body, attachments }. Ten a day. Answers { id }. */
async function fileIdea({ env, actor, request }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  if (!(await suggestionsOn(env))) return refused('Suggestions are switched off right now.');
  if (await accountGone(env, actor.id)) return refused('This account was deleted.');
  const b = await readJson(request, 64 * 1024);
  if (!IDEA_AREAS.includes(b.area)) return refused('Choose which part of the community it’s about.');
  const title = text(b.title, 200);
  const body = text(b.body, 4000);
  if (chars(title) === 0) return refused('Give your idea a short title.');
  if (chars(body) === 0) return refused('Say what you’d like and why.');
  let files;
  try { files = checkAttachments(actor.id, b.attachments); } catch (e) { return refused(e.message); }
  const today = await env.DB.prepare('select count(*) as n from feature_suggestions where author_id = ?1 and created_at > ?2').bind(actor.id, ago(86400e3)).first();
  if (today.n >= PER_DAY) return refused('You’ve shared a lot of ideas today. Thank you! Add to one of them tomorrow.');
  const id = crypto.randomUUID();
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare('insert into feature_suggestions (id, author_id, area, title, body, created_at, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?6)').bind(id, actor.id, b.area, title, body, at),
    ...attachmentStatements(env, 'idea', id, files, at),
  ]);
  return json({ id });
}

const isTeam = (actor) => actor.signedIn && (actor.role === 'moderator' || actor.role === 'super_admin');
/** No self-review: a moderator may not triage their own bug report or review their own idea. A Super Admin may (it earns no points, builder.js). */
const ownItem = (actor, ownerId) => Boolean(ownerId) && ownerId === actor.id && actor.role !== 'super_admin';

/**
 * GET /suggestions (signed in, feature_suggestions on): the board, newest first (300). Spam is left out for members (the
 * team sees it). Each idea: area, title, body, status, author name, upvotes, whether you voted, whether it's yours. Its
 * attachments only for its author and the team.
 */
async function listIdeas({ env, actor }) {
  if (!(await suggestionsOn(env)) && !isTeam(actor)) return json([]);
  const team = isTeam(actor);
  const { results } = await env.DB.prepare(`select s.*, (select count(*) from feature_votes v where v.suggestion_id = s.id) as votes,
      exists (select 1 from feature_votes v where v.suggestion_id = s.id and v.profile_id = ?1) as mine_vote
    from feature_suggestions s ${team ? '' : "where s.triage is null or s.triage <> 'spam'"} order by s.created_at desc limit 300`).bind(actor.id).all();
  const visible = results.filter((r) => team || r.author_id === actor.id).map((r) => r.id);
  const [names, files] = await Promise.all([namesOf(env, results.map((r) => r.author_id)), attachmentsOf(env, 'idea', visible)]);
  return json(results.map((r) => ({
    id: r.id, area: r.area, title: r.title, body: r.body, status: r.status, triage: r.triage, duplicate_of: r.duplicate_of,
    author_id: r.author_id, author_name: r.author_id ? names.get(r.author_id) ?? null : null, mine: r.author_id === actor.id,
    votes: r.votes, voted: r.mine_vote === 1, created_at: r.created_at, attachments: files.get(r.id) ?? [],
  })));
}

/** POST /suggestions/:id/vote { on } (signed in): upvote another member's idea, or take your vote back. Never your own. */
async function voteIdea({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  if (!(await suggestionsOn(env))) return refused('Suggestions are switched off right now.');
  const b = await readJson(request);
  const idea = isId(params.id) ? await env.DB.prepare('select id, author_id, triage from feature_suggestions where id = ?1').bind(params.id).first() : null;
  if (!idea || idea.triage === 'spam') return refused('That idea isn’t here.', 404);
  if (idea.author_id === actor.id) return refused('You can’t upvote your own idea.');
  if (b.on === false) await env.DB.prepare('delete from feature_votes where suggestion_id = ?1 and profile_id = ?2').bind(idea.id, actor.id).run();
  else await env.DB.prepare('insert or ignore into feature_votes (suggestion_id, profile_id, created_at) values (?1, ?2, ?3)').bind(idea.id, actor.id, nowIso()).run();
  await ideaChanged(env, idea.id, actor.id);
  const n = await env.DB.prepare('select count(*) as n from feature_votes where suggestion_id = ?1').bind(idea.id).first();
  return json({ votes: n.n, voted: b.on !== false });
}

/**
 * POST /suggestions/:id/status { status } (the team): New, Under review, Planned, Building, Done or Not planned. Audited.
 * The author hears when it is planned and when it ships (Done).
 */
async function setIdeaStatus({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  if (!(await suggestionsOn(env))) return refused('Suggestions are switched off right now.');
  const b = await readJson(request);
  if (!IDEA_STATUSES.includes(b.status)) return refused('Choose a status.');
  const idea = isId(params.id) ? await env.DB.prepare('select id, author_id, status, title from feature_suggestions where id = ?1').bind(params.id).first() : null;
  if (!idea) return refused('That idea isn’t here.', 404);
  if (ownItem(actor, idea.author_id)) return refused('Someone else on the team needs to review your own idea.', 403);
  const at = nowIso();
  const tell = idea.status !== b.status && (b.status === 'planned' || b.status === 'done');
  await env.DB.batch([
    env.DB.prepare('update feature_suggestions set status = ?2, updated_at = ?3 where id = ?1').bind(idea.id, b.status, at),
    auditStatement(env, actor.id, 'support', `Idea marked ${b.status.replace(/_/g, ' ')}`, { kind: 'feature_suggestion', target: idea.id, action: 'idea_status',
      before: { status: idea.status }, after: { status: b.status } }),
    ...(tell ? notifyStatements(env, idea.author_id, 'feedback_update', actor.id, { detail: b.status === 'done' ? 'idea_done' : 'idea_planned', link: '/ideas' }) : []),
  ]);
  await ideaChanged(env, idea.id, actor.id);
  return json({ id: idea.id, status: b.status });
}

/** POST /suggestions/:id/triage { triage: 'duplicate' | 'spam' | null, duplicate_of? } (the team). Audited. */
async function triageIdea({ env, actor, request, params }) {
  if (actor.viewAs) return refused('Exit View as first.', 403);
  if (!(await suggestionsOn(env))) return refused('Suggestions are switched off right now.');
  const b = await readJson(request);
  if (b.triage !== null && !IDEA_TRIAGE.includes(b.triage)) return refused('Choose duplicate, spam, or clear it.');
  const idea = isId(params.id) ? await env.DB.prepare('select id, author_id, triage, duplicate_of from feature_suggestions where id = ?1').bind(params.id).first() : null;
  if (!idea) return refused('That idea isn’t here.', 404);
  if (ownItem(actor, idea.author_id)) return refused('Someone else on the team needs to review your own idea.', 403);
  let dup = null;
  if (b.triage === 'duplicate') {
    dup = isId(b.duplicate_of) && b.duplicate_of !== idea.id ? (await env.DB.prepare('select id from feature_suggestions where id = ?1').bind(b.duplicate_of).first())?.id ?? null : null;
    if (!dup) return refused('Choose the idea this one repeats.');
  }
  await env.DB.batch([
    env.DB.prepare('update feature_suggestions set triage = ?2, duplicate_of = ?3, updated_at = ?4 where id = ?1').bind(idea.id, b.triage, dup, nowIso()),
    auditStatement(env, actor.id, 'support', b.triage ? `Idea marked ${b.triage}` : 'Idea triage cleared', { kind: 'feature_suggestion', target: idea.id, action: `idea_triage_${b.triage ?? 'clear'}`,
      before: { triage: idea.triage, duplicate_of: idea.duplicate_of }, after: { triage: b.triage, duplicate_of: dup } }),
  ]);
  await ideaChanged(env, idea.id, actor.id);
  return json({ id: idea.id, triage: b.triage, duplicate_of: dup });
}

export const feedbackRoutes = [
  { method: 'POST', path: '/feedback/bugs', module: 'bug_report_v2', allow: member, handler: fileBug },
  { method: 'GET', path: '/feedback/bugs', module: 'bug_report_v2', allow: moderator, handler: listBugs },
  { method: 'POST', path: '/feedback/bugs/:id/triage', module: 'bug_report_v2', allow: moderator, handler: triageBug },
  { method: 'GET', path: '/suggestions', module: 'feature_suggestions', allow: member, handler: listIdeas },
  { method: 'POST', path: '/suggestions', module: 'feature_suggestions', allow: member, handler: fileIdea },
  { method: 'POST', path: '/suggestions/:id/vote', module: 'feature_suggestions', allow: member, handler: voteIdea },
  { method: 'POST', path: '/suggestions/:id/status', module: 'feature_suggestions', allow: moderator, handler: setIdeaStatus },
  { method: 'POST', path: '/suggestions/:id/triage', module: 'feature_suggestions', allow: moderator, handler: triageIdea },
];
