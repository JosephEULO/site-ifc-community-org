// Send Feedback card (switch feedback_card; owner, Dec 20, 2026: "I want this style of card for Bugs, Ideas and Questions in
// the community"; migrations/0066_feedback_card.sql). Starts off; a missing row reads as off, and before 0066 the routes
// answer 404 module_off for everyone (moduleGate.js SEEDED_OFF). With the row there but off they answer 404 module_off too.
//
// One card, three kinds, filed into the stores the team already reads:
// - bug:      a bug_reports row (the same row the Report a Bug forms file: the Support inbox, Admin and the Feedback page
//             show it); the page goes in where_seen; the screenshot in feedback_files and bug_report_screenshots; the team
//             gets the bug_report email, as for the forms.
// - idea:     a feature_suggestions row (area "other", the first line as its title, the message as its body); the
//             screenshot in feedback_files.
// - question: a support chat (support_conversations + support_messages) that asks for a person straight away (the helper is
//             paused), with the support_person email to the team, so it is in the Support inbox.
// What was sent with it (the page as a path, the member's sign-in email read here from their session, never from the
// browser, up to five recent browser errors, trimmed and redacted, and the screenshot path) is kept in
// feedback_card_context, for moderators and the Super Admin only; the email itself for the Super Admin only. Ten of each kind a day per member, counted with the forms'.
import { member, moderator, superAdminPasses } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { gateOpen } from '../modules.js';
import { btrim, chars } from '../rules/profile.js';
import { accountGone, displayName, queueTeamEmail } from './support.js';

export const FEEDBACK_KINDS = ['bug', 'idea', 'question'];
export const MAX_MESSAGE = 2000;
export const MAX_SHOT_BYTES = 3 * 1024 * 1024;
export const SHOT_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const MAX_ERRORS = 5;
const MAX_ERROR_CHARS = 300;
const PER_DAY = 10;

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const off = () => json({ error: 'module_off', errors: ['This feature is switched off right now.'] }, 404);
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const left = (s, n) => [...String(s ?? '')].slice(0, n).join('');
// eslint-disable-next-line no-control-regex
const clean = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '') : '');
const ago = (ms) => new Date(Date.now() - ms).toISOString();

/** One literal read of the switch, so the module-catalog test can see it is read. A missing row is off. */
export const feedbackCardOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'feedback_card'").first())?.enabled === 1
  && (await gateOpen(env, 'feedback_card'));

/**
 * Hides what must never be kept from a browser error line: bearer tokens, JWTs, key=value secrets, query strings and
 * fragments of addresses, email addresses and any long opaque string (a token, a key, an id). The same rules as the app's
 * src/core/feedback/recentErrors.ts, applied again here.
 */
export function redact(line) {
  return String(line ?? '')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [hidden]')
    .replace(/\beyJ[\w-]+\.[\w-]+(\.[\w-]+)?/g, '[hidden]')
    .replace(/\b(token|access_token|refresh_token|id_token|key|api_key|apikey|secret|password|passwd|pwd|code|auth|session|signature|sig)\s*([=:])\s*[^\s&"',;]+/gi, '$1$2[hidden]')
    .replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/gi, '$1')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/[A-Za-z0-9_\-+/=]{24,}/g, '[hidden]');
}

/** The page: a path on this site only (no query string or fragment, which can carry tokens), redacted, 300 at most. */
export function cleanPage(v) {
  const s = btrim(clean(v)).split(/[?#]/)[0];
  if (!s.startsWith('/') || s.startsWith('//') || /\s/.test(s)) return '';
  return left(redact(s), 300);
}

/** Recent browser errors: up to five lines of text, each trimmed, redacted and cut to 300 characters. Anything else is dropped. */
export function cleanErrors(v) {
  if (!Array.isArray(v)) return [];
  return v.filter((e) => typeof e === 'string').slice(-MAX_ERRORS)
    .map((e) => left(redact(btrim(clean(e).replace(/\s+/g, ' '))), MAX_ERROR_CHARS)).filter((e) => e.length > 0);
}

/** The screenshot: one image the media Worker stored as a private post image in the member's own folder. */
function checkShot(actorId, s) {
  if (s === undefined || s === null) return { shot: null };
  if (typeof s !== 'object' || Array.isArray(s)) return { problem: 'That screenshot can’t be used.' };
  if (!SHOT_TYPES.includes(s.mime)) return { problem: 'Attach a PNG, JPEG or WebP image.' };
  const size = Number(s.size);
  if (!Number.isInteger(size) || size <= 0) return { problem: 'That screenshot can’t be used.' };
  if (size > MAX_SHOT_BYTES) return { problem: 'Screenshots can be up to 3 MB.' };
  const path = typeof s.path === 'string' ? s.path : '';
  if (path.split('/')[0] !== actorId || !/^[0-9a-f-]{36}\/[A-Za-z0-9_-]{8,64}\.(webp|png|jpg|jpeg)$/.test(path)) return { problem: 'That screenshot isn’t yours.' };
  return { shot: { path, name: left(btrim(clean(s.name)), 160), mime: s.mime, size } };
}

const count = async (env, sql, id) => (await env.DB.prepare(sql).bind(id, ago(86400e3)).first()).n;
const LIMITS = {
  bug: ['select count(*) as n from bug_reports where reporter_id = ?1 and created_at > ?2', 'You’ve sent a lot of bug reports today. Thank you! Please add to one of them in a support chat.'],
  idea: ['select count(*) as n from feature_suggestions where author_id = ?1 and created_at > ?2', 'You’ve shared a lot of ideas today. Thank you! Add to one of them tomorrow.'],
  question: ['select count(*) as n from support_conversations where member_id = ?1 and created_at > ?2', 'You’ve asked a lot of questions today. Carry on in one of your support chats.'],
};

/**
 * POST /feedback/send (signed in, feedback_card on): { type: bug | idea | question, message, page, errors, screenshot? }.
 * screenshot is { path, mime, size, name } of an image already put up as a private post image. Answers { kind, id }.
 */
async function send({ env, actor, request }) {
  if (!(await feedbackCardOn(env))) return off();
  if (actor.viewAs) return refused('Exit View as first.', 403);
  if (await accountGone(env, actor.id)) return refused('This account was deleted.');
  const b = await readJson(request, 32 * 1024);
  const kind = b?.type;
  if (!FEEDBACK_KINDS.includes(kind)) return refused('Choose Bug, Idea or Question.');
  const message = btrim(clean(b.message));
  if (chars(message) === 0) return refused('Write a message first.');
  if (chars(message) > MAX_MESSAGE) return refused('Keep it to 2,000 characters.');
  const { shot, problem } = checkShot(actor.id, b.screenshot);
  if (problem) return refused(problem);
  // One screenshot, one item: an image already attached to a report, an idea or a card is refused (feedback_files.path is unique).
  if (shot && (await env.DB.prepare(`select 1 from feedback_files where path = ?1 union all select 1 from bug_report_screenshots where path = ?1
      union all select 1 from feedback_card_context where screenshot_path = ?1 limit 1`).bind(shot.path).first())) {
    return refused('That screenshot is already attached to something else. Attach it again.');
  }
  // Where the media bucket is bound, the stored image itself must be there and within the limit too, whatever the browser said.
  if (shot && env.MEDIA) {
    const stored = await env.MEDIA.head(`post-images/${shot.path}`);
    if (!stored) return refused('That screenshot can’t be found. Attach it again.');
    if (stored.size > MAX_SHOT_BYTES) return refused('Screenshots can be up to 3 MB.');
  }
  const [sql, tooMany] = LIMITS[kind];
  if ((await count(env, sql, actor.id)) >= PER_DAY) return refused(tooMany);

  const page = cleanPage(b.page);
  const errors = cleanErrors(b.errors);
  // The sign-in email comes from the member's own profile row, never from what the browser sent.
  const email = (await env.DB.prepare('select email from profiles where id = ?1').bind(actor.id).first())?.email ?? '';
  const id = crypto.randomUUID();
  const at = nowIso();
  const name = await displayName(env, actor.id);
  const stmts = [];
  if (kind === 'bug') {
    stmts.push(env.DB.prepare(`insert into bug_reports (id, reporter_id, conversation_id, what_happened, where_seen, device, steps, screenshot, filed_by_helper, created_at, updated_at)
      values (?1, ?2, null, ?3, ?4, '', '', null, 0, ?5, ?5)`).bind(id, actor.id, message, page, at));
    if (shot) {
      stmts.push(env.DB.prepare(`insert into feedback_files (id, item_kind, item_id, bucket, path, name, mime, size, position, created_at)
        values (?1, 'bug', ?2, 'post-images', ?3, ?4, ?5, ?6, 0, ?7)`).bind(crypto.randomUUID(), id, shot.path, shot.name, shot.mime, shot.size, at));
      stmts.push(env.DB.prepare('insert into bug_report_screenshots (bug_id, path, position, created_at) values (?1, ?2, 0, ?3)').bind(id, shot.path, at));
    }
    stmts.push(queueTeamEmail(env, 'bug_report', { reporterName: name, what: left(message, 300), whereSeen: page }, at));
  } else if (kind === 'idea') {
    const title = left(btrim(message.split('\n').find((l) => btrim(l) !== '') ?? message), 120);
    stmts.push(env.DB.prepare("insert into feature_suggestions (id, author_id, area, title, body, created_at, updated_at) values (?1, ?2, 'other', ?3, ?4, ?5, ?5)")
      .bind(id, actor.id, title, message, at));
    if (shot) {
      stmts.push(env.DB.prepare(`insert into feedback_files (id, item_kind, item_id, bucket, path, name, mime, size, position, created_at)
        values (?1, 'idea', ?2, 'post-images', ?3, ?4, ?5, ?6, 0, ?7)`).bind(crypto.randomUUID(), id, shot.path, shot.name, shot.mime, shot.size, at));
    }
  } else {
    const subject = left(btrim(message.replace(/\s+/g, ' ')), 120);
    stmts.push(env.DB.prepare(`insert into support_conversations (id, member_id, subject, wants_person, helper_paused, created_at, last_message_at)
      values (?1, ?2, ?3, 1, 1, ?4, ?4)`).bind(id, actor.id, subject, at));
    stmts.push(env.DB.prepare("insert into support_messages (conversation_id, author_kind, author_id, body, created_at) values (?1, 'member', ?2, ?3, ?4)")
      .bind(id, actor.id, message, at));
    stmts.push(queueTeamEmail(env, 'support_person', { memberName: name, subject }, at));
  }
  stmts.push(env.DB.prepare(`insert into feedback_card_context (id, kind, item_id, profile_id, page, email, errors, screenshot_path, created_at)
    values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`).bind(crypto.randomUUID(), kind, id, actor.id, page, email, JSON.stringify(errors), shot?.path ?? null, at));
  await env.DB.batch(stmts);
  return json({ kind, id });
}

/**
 * GET /feedback/context/:kind/:id (moderators and the Super Admin, feedback_card on): what was sent with a card item, or
 * null when it was filed another way. { page, email, errors, screenshot: { bucket, path } | null, created_at }.
 * The sign-in email goes to the Super Admin only (as every other read of profiles.email): moderators get email null
 * (review of PR #121, owner decision). A Super Admin viewing the site as another level is not the Super Admin here.
 */
async function context({ env, actor, params }) {
  if (!(await feedbackCardOn(env))) return off();
  if (!FEEDBACK_KINDS.includes(params.kind) || !isId(params.id)) return json(null);
  const r = await env.DB.prepare('select page, email, errors, screenshot_path, created_at from feedback_card_context where kind = ?1 and item_id = ?2').bind(params.kind, params.id).first();
  if (!r) return json(null);
  let errors = [];
  try { errors = JSON.parse(r.errors); } catch { errors = []; }
  return json({ page: r.page, email: superAdminPasses(actor) ? r.email : null, errors: Array.isArray(errors) ? errors : [], screenshot: r.screenshot_path ? { bucket: 'post-images', path: r.screenshot_path } : null, created_at: r.created_at });
}

/** Whether a private post image is a card screenshot (the media rules let the team read these). False before 0066. */
export async function isFeedbackCardShot(env, path) {
  try {
    return Boolean(await env.DB.prepare('select 1 from feedback_card_context where screenshot_path = ?1').bind(path).first());
  } catch (e) {
    if (/no such table: feedback_card_context/.test(String(e?.message ?? e))) return false;
    throw e;
  }
}

export const feedbackCardRoutes = [
  { method: 'POST', path: '/feedback/send', module: 'feedback_card', allow: member, handler: send },
  { method: 'GET', path: '/feedback/context/:kind/:id', module: 'feedback_card', allow: moderator, handler: context },
];
