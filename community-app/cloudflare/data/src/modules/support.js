// The member support chat, the support team's inbox and settings, the Help page text and bug reports: ported one for
// one from 20261113110000_admin_operations.sql (and the log_support_reply trigger from 20261113140000_ai_guide_live.sql).
// Each route names the Supabase table read or function it stands in for, keeps its checks in the same order with the
// same words, and answers in the shape the function or table read returned (rows with the same embedded
// `member` / `author` / `reporter` names), so the app's row mapping is shared with the Supabase twin.
//
// Reads that only signed-in people could make on Supabase (the support tables were granted to `authenticated` only)
// need a member here too. Writes are open at the router and check who is asking themselves, with each function's own
// words for a visitor. The AI helper (the support-helper Edge Function and the service-only functions it calls:
// support_helper_context, add_helper_message, helper_unavailable, and file_bug_report's "filed by the helper" path)
// hasn't moved yet, so nothing here answers as the helper except ask_for_person's fixed line.
import { anyone, member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { demoOn } from '../profiles.js';
import { byIds } from '../posts.js';
import { Problems, btrim, chars } from '../rules/profile.js';
import { gateOpen } from '../modules.js';
import { notifyStatements } from '../notify.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const ago = (ms) => new Date(Date.now() - ms).toISOString();
/** Postgres left(): the first n characters (not UTF-16 units). */
const left = (s, n) => [...String(s ?? '')].slice(0, n).join('');
/** jsonb ->> : a string as it is, null for null or missing, any other value as its JSON text. */
const asText = (v) => (v === undefined || v === null ? null : typeof v === 'string' ? v : JSON.stringify(v));

/** private.can_moderate and private.is_super_admin (private.my_role is the profile's platform_role). */
const canModerate = (actor) => actor.signedIn && (actor.role === 'moderator' || actor.role === 'super_admin');
const isSuperAdmin = (actor) => actor.signedIn && actor.role === 'super_admin';

/** private.support_text: control characters out (not tabs or new lines), spaces trimmed, 4,000 characters at most. */
// eslint-disable-next-line no-control-regex
const supportText = (body) => left(btrim(String(body ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')), 4000);

/** private.is_trashed_profile and the deleted check start_support_conversation adds. */
export const accountGone = async (env, id, { deletedToo = false } = {}) => {
  const p = await env.DB.prepare('select trashed_at, deleted_at from profiles where id = ?1').bind(id).first();
  return Boolean(p && (p.trashed_at || (deletedToo && p.deleted_at)));
};

/**
 * private.queue_support_team_email through private.queue_email: one waiting email per community moderator and the
 * Super Admin (not deleted, not trashed, not an AI account), with their first name merged in like queue_email does.
 */
export const queueTeamEmail = (env, template, data, at) => env.DB.prepare(`insert into email_outbox (template, profile_id, application_id, data, created_at)
  select ?1, p.id, null, json_patch(json_object('firstName', coalesce(nullif(trim(substr(trim(p.display_name), 1, instr(trim(p.display_name) || ' ', ' ') - 1)), ''), 'there')), ?2), ?3
  from profiles p where p.platform_role in ('moderator', 'super_admin') and p.deleted_at is null and p.trashed_at is null and p.is_ai = 0`)
  .bind(template, JSON.stringify(data ?? {}), at);

export const displayName = async (env, id) => (await env.DB.prepare('select display_name from profiles where id = ?1').bind(id).first())?.display_name ?? null;

/**
 * The embedded profile names (member:profiles(display_name) and the like), with the profiles read rules: profiles are
 * public, trashed members are hidden from everyone but themselves, demo people only while demo content is on.
 * A hidden or missing profile embeds as null, as PostgREST does.
 */
async function names(env, actor, ids) {
  const rows = await byIds(env, 'select id, display_name, trashed_at, is_demo from profiles where id in ({ids})', ids);
  const demo = rows.some((r) => r.is_demo === 1) ? await demoOn(env) : false;
  const out = new Map();
  for (const r of rows) {
    if (r.trashed_at && r.id !== actor.id) continue;
    if (r.is_demo === 1 && !demo) continue;
    out.set(r.id, { display_name: r.display_name });
  }
  return out;
}

// Rows in the shapes of the Supabase selects --------------------------------------------------------------------

const CHAT_COLUMNS = 'id, member_id, subject, status, helper_paused, wants_person, created_at, last_message_at';

/** CHAT_SELECT: the conversation columns with member:profiles!support_conversations_member_id_fkey(display_name). */
async function chatRows(env, actor, rows) {
  const who = await names(env, actor, rows.map((r) => r.member_id));
  return rows.map((r) => ({ ...r, helper_paused: r.helper_paused === 1, wants_person: r.wants_person === 1, member: who.get(r.member_id) ?? null }));
}

/** The support_conversations read rule ("your own support chats, or all for the support team"), as SQL. ?1 is the reader. */
const SEES_CHAT = '(member_id = ?1 or ?2 = 1)';
const chatBinds = (actor) => [actor.id, canModerate(actor) ? 1 : 0];

/** BUG_SELECT: every bug_reports column with reporter:profiles!bug_reports_reporter_id_fkey(display_name). */
async function bugRows(env, actor, rows) {
  const who = await names(env, actor, rows.map((r) => r.reporter_id));
  const shots = new Map();
  for (const s of await byIds(env, 'select bug_id, path from bug_report_screenshots where bug_id in ({ids}) order by position', rows.map((r) => r.id))) {
    shots.set(s.bug_id, [...(shots.get(s.bug_id) ?? []), s.path]);
  }
  return rows.map((r) => ({ ...r, filed_by_helper: r.filed_by_helper === 1, reporter: r.reporter_id ? who.get(r.reporter_id) ?? null : null, screenshots: shots.get(r.id) ?? [] }));
}

/** The bug_reports read rule ("your own bug reports, or all for the support team"), as SQL. */
const SEES_BUG = '(reporter_id = ?1 or ?2 = 1)';

/**
 * The single support_settings row. Supabase's migration always made it; here a missing row reads as that default row,
 * and the first save makes it.
 */
const DEFAULT_SETTINGS = { id: 1, help_text: '', helper_name: 'Support helper', helper_on: 0, model: 'claude-haiku-5-5', daily_reply_cap: 200, monthly_reply_cap: 3000, member_daily_cap: 30, updated_at: null, updated_by: null };
const settingsRow = async (env) => (await env.DB.prepare('select * from support_settings order by id desc limit 1').first()) ?? DEFAULT_SETTINGS;
const settingsOut = (r) => ({ ...r, id: true, helper_on: r.helper_on === 1 });

// The Help page -------------------------------------------------------------------------------------------------

/** public.help_page: the help text and the helper's name, for anyone. */
async function helpPage({ env }) {
  const s = await settingsRow(env);
  return json({ helpText: s.help_text, helperName: s.helper_name, helperOn: s.helper_on === 1 });
}

// Support chats -------------------------------------------------------------------------------------------------

/** listMySupportChats: the support_conversations read of your own chats, newest message first. */
async function myChats({ env, actor }) {
  const rows = (await env.DB.prepare(`select ${CHAT_COLUMNS} from support_conversations where member_id = ?1 order by last_message_at desc`).bind(actor.id).all()).results;
  return json(await chatRows(env, actor, rows));
}

/**
 * getSupportChat: the conversation read (maybeSingle) and the support_messages read ("messages in support chats you
 * can see", by id, with author:profiles!support_messages_author_id_fkey(display_name)). Answers { chat, messages }:
 * chat is null and messages empty when the chat isn't yours (or the asker isn't on the support team).
 */
async function oneChat({ env, actor, params }) {
  if (!isId(params.id)) return json({ chat: null, messages: [] });
  const row = await env.DB.prepare(`select ${CHAT_COLUMNS} from support_conversations where id = ?3 and ${SEES_CHAT}`).bind(...chatBinds(actor), params.id).first();
  if (!row) return json({ chat: null, messages: [] });
  const msgs = (await env.DB.prepare('select id, author_kind, author_id, body, created_at from support_messages where conversation_id = ?1 order by id').bind(row.id).all()).results;
  const who = await names(env, actor, msgs.map((m) => m.author_id));
  return json({
    chat: (await chatRows(env, actor, [row]))[0],
    messages: msgs.map(({ author_id: a, ...m }) => ({ ...m, author: a ? who.get(a) ?? null : null })),
  });
}

/** public.start_support_conversation: answers the new chat's id. */
async function startChat({ env, actor, request }) {
  return run(async () => {
    const { first_message: firstMessage = null, subject = '' } = await readJson(request);
    const body = supportText(firstMessage);
    if (!actor.signedIn) refuse('Sign in to chat with support.');
    if (await accountGone(env, actor.id, { deletedToo: true })) refuse('This account was deleted.');
    if (body === '') refuse('Write a message first.');
    const today = await env.DB.prepare('select count(*) as n from support_conversations where member_id = ?1 and created_at > ?2').bind(actor.id, ago(86400e3)).first();
    if (today.n >= 10) refuse('You\'ve started a lot of chats today. Carry on in one of them.');
    const id = crypto.randomUUID();
    const at = nowIso();
    const topic = left(btrim(asText(subject) || body), 120);
    await env.DB.batch([
      env.DB.prepare(`insert into support_conversations (id, member_id, subject, created_at, last_message_at) values (?1, ?2, ?3, ?4, ?4)`).bind(id, actor.id, topic, at),
      env.DB.prepare(`insert into support_messages (conversation_id, author_kind, author_id, body, created_at) values (?1, 'member', ?2, ?3, ?4)`).bind(id, actor.id, body, at),
    ]);
    return json(id);
  });
}

/** public.send_support_message: answers { helperMayReply }. A team member writing pauses the helper. */
async function sendMessage({ env, actor, request, params }) {
  return run(async () => {
    const { body: raw = null } = await readJson(request);
    const text = supportText(raw);
    const staff = canModerate(actor);
    if (!actor.signedIn) refuse('Sign in to chat with support.');
    const c = isId(params.id) ? await env.DB.prepare('select * from support_conversations where id = ?1').bind(params.id).first() : null;
    if (!c || !(c.member_id === actor.id || staff)) refuse('Chat not found.');
    if (text === '') refuse('Write a message first.');
    const at = nowIso();
    if (c.member_id === actor.id) {
      if (await accountGone(env, actor.id)) refuse('This account was deleted.');
      const hour = await env.DB.prepare(`select count(*) as n from support_messages m join support_conversations x on x.id = m.conversation_id
        where x.member_id = ?1 and m.author_kind = 'member' and m.created_at > ?2`).bind(actor.id, ago(3600e3)).first();
      if (hour.n >= 60) refuse('That\'s a lot of messages in an hour. Please wait a little.');
      await env.DB.batch([
        env.DB.prepare(`insert into support_messages (conversation_id, author_kind, author_id, body, created_at) values (?1, 'member', ?2, ?3, ?4)`).bind(c.id, actor.id, text, at),
        env.DB.prepare(`update support_conversations set status = 'open', closed_at = null, last_message_at = ?2 where id = ?1`).bind(c.id, at),
      ]);
      return json({ helperMayReply: c.helper_paused !== 1 });
    }
    await env.DB.batch([
      env.DB.prepare(`insert into support_messages (conversation_id, author_kind, author_id, body, created_at) values (?1, 'staff', ?2, ?3, ?4)`).bind(c.id, actor.id, text, at),
      env.DB.prepare(`update support_conversations set helper_paused = 1, status = 'open', closed_at = null, last_message_at = ?2 where id = ?1`).bind(c.id, at),
    ]);
    return json({ helperMayReply: false });
  });
}

const PERSON_LINE = 'I\'ve asked a person from the team to reply here. You\'ll see their answer in this chat.';

/** public.ask_for_person: the member asks for a person; the helper pauses, says so, and the team gets an email. */
async function askForPerson({ env, actor, params }) {
  return run(async () => {
    const c = isId(params.id) ? await env.DB.prepare('select * from support_conversations where id = ?1').bind(params.id).first() : null;
    if (!c || !actor.signedIn || c.member_id !== actor.id) refuse('Chat not found.');
    if (c.wants_person === 1) return json(null);
    const at = nowIso();
    await env.DB.batch([
      env.DB.prepare(`update support_conversations set wants_person = 1, helper_paused = 1, status = 'open', closed_at = null, last_message_at = ?2 where id = ?1`).bind(c.id, at),
      env.DB.prepare(`insert into support_messages (conversation_id, author_kind, body, created_at) values (?1, 'helper', ?2, ?3)`).bind(c.id, PERSON_LINE, at),
      // The log_support_reply trigger (private.guide_log_line): every helper message goes in the AI log.
      env.DB.prepare(`insert into guide_log (at, feature, action, trigger_kind, job_id, target_profile_id, space_id, post_id, summary)
        values (?1, 'support', 'support_reply', 'support_chat', null, ?2, null, null, ?3)`).bind(at, c.member_id, left(PERSON_LINE.replace(/\s+/g, ' '), 300)),
      queueTeamEmail(env, 'support_person', { memberName: await displayName(env, c.member_id), subject: c.subject }, at),
    ]);
    return json(null);
  });
}

/** public.hand_back_to_helper: the team lets the helper answer again. */
async function handBack({ env, actor, params }) {
  return run(async () => {
    if (!canModerate(actor)) refuse('Only the support team can do that.');
    const done = isId(params.id) ? await env.DB.prepare('update support_conversations set helper_paused = 0, wants_person = 0 where id = ?1').bind(params.id).run() : null;
    if (!done || done.meta.changes === 0) refuse('Chat not found.');
    return json(null);
  });
}

/** public.close_support_conversation: the member or the team closes the chat. */
async function closeChat({ env, actor, params }) {
  return run(async () => {
    const done = isId(params.id) && actor.signedIn
      ? await env.DB.prepare(`update support_conversations set status = 'closed', closed_at = ?3 where id = ?1 and (member_id = ?2 or ?4 = 1)`)
        .bind(params.id, actor.id, nowIso(), canModerate(actor) ? 1 : 0).run()
      : null;
    if (!done || done.meta.changes === 0) refuse('Chat not found.');
    return json(null);
  });
}

/** supportInbox: the support_conversations read (your own, or all for the team), newest message first, 200 at most. */
async function inbox({ env, actor }) {
  const rows = (await env.DB.prepare(`select ${CHAT_COLUMNS} from support_conversations where ${SEES_CHAT} order by last_message_at desc limit 200`).bind(...chatBinds(actor)).all()).results;
  return json(await chatRows(env, actor, rows));
}

// Bug reports ---------------------------------------------------------------------------------------------------

const SCREENSHOT = /^bug\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(webp|png|jpg)$/;
/** Screenshots on the Report a Bug form (switch bug_screenshots, off until its row says 1): up to 3 images the media
 *  Worker stored as post images in the reporter's own folder (post-images/{reporter}/{file}). */
const MAX_SHOTS = 3;
const shotPath = (owner, p) => typeof p === 'string' && p.startsWith(`${owner}/`) && /^[0-9a-f-]{36}\/[A-Za-z0-9_-]{8,64}\.(webp|gif|png|jpg|jpeg)$/.test(p);
const screenshotsOn = async (env) => (await env.DB.prepare("select enabled from community_modules where id = 'bug_screenshots'").first())?.enabled === 1
  && (await gateOpen(env, 'bug_screenshots'));

/** public.file_bug_report, as a member files it (the helper's path waits for the helper to move): answers the id. */
async function fileBug({ env, actor, request }) {
  return run(async () => {
    const { what_happened: what = null, where_seen: where = '', device = '', steps = '', conversation = null, screenshot = null, screenshots = [] } = await readJson(request);
    if (!actor.signedIn) refuse('Sign in to report a bug.');
    if (await accountGone(env, actor.id)) refuse('This account was deleted.');
    if (conversation !== null && !(isId(conversation) && await env.DB.prepare('select 1 from support_conversations where id = ?1 and member_id = ?2').bind(conversation, actor.id).first())) {
      refuse('Chat not found.');
    }
    const today = await env.DB.prepare('select count(*) as n from bug_reports where reporter_id = ?1 and created_at > ?2').bind(actor.id, ago(86400e3)).first();
    if (today.n >= 10) refuse('You\'ve sent a lot of bug reports today. Thank you! Please add to one of them in a support chat.');
    const shot = asText(screenshot);
    if (shot !== null && shot.split('/')[1] !== actor.id) refuse('That screenshot isn\'t yours.');
    const whatText = btrim(asText(what) ?? '');
    if (chars(whatText) === 0) refuse('Say what happened.');
    // The bug_reports_screenshot_check constraint, in Postgres's words.
    if (shot !== null && !SCREENSHOT.test(shot)) refuse('new row for relation "bug_reports" violates check constraint "bug_reports_screenshot_check"');
    const shots = Array.isArray(screenshots) ? screenshots : null;
    if (shots === null) refuse('Those screenshots can\'t be used.');
    if (shots.length > 0 && !(await screenshotsOn(env))) refuse('Screenshots are switched off right now.');
    if (shots.length > MAX_SHOTS) refuse(`Add up to ${MAX_SHOTS} screenshots.`);
    if (shots.some((p) => !shotPath(actor.id, p)) || new Set(shots).size !== shots.length) refuse('That screenshot isn\'t yours.');
    const id = crypto.randomUUID();
    const at = nowIso();
    const whereText = left(btrim(asText(where) ?? ''), 300);
    await env.DB.batch([
      env.DB.prepare(`insert into bug_reports (id, reporter_id, conversation_id, what_happened, where_seen, device, steps, screenshot, filed_by_helper, created_at, updated_at)
        values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, ?9, ?9)`)
        .bind(id, actor.id, conversation, left(whatText, 2000), whereText, left(btrim(asText(device) ?? ''), 300), left(btrim(asText(steps) ?? ''), 2000), shot, at),
      ...shots.map((p, i) => env.DB.prepare('insert into bug_report_screenshots (bug_id, path, position, created_at) values (?1, ?2, ?3, ?4)').bind(id, p, i, at)),
      queueTeamEmail(env, 'bug_report', { reporterName: await displayName(env, actor.id), what: left(whatText, 300), whereSeen: whereText }, at),
    ]);
    return json(id);
  });
}

/** listBugReports: the bug_reports read (your own, or all for the team), newest first, 200 at most. */
async function listBugs({ env, actor }) {
  const rows = (await env.DB.prepare(`select * from bug_reports where ${SEES_BUG} order by created_at desc limit 200`).bind(...chatBinds(actor)).all()).results;
  return json(await bugRows(env, actor, rows));
}

/** One bug report (the bug_reports read by id, .single()): the row, or null when it isn't there or isn't yours to see. */
async function oneBug({ env, actor, params }) {
  const row = isId(params.id) ? await env.DB.prepare(`select * from bug_reports where id = ?3 and ${SEES_BUG}`).bind(...chatBinds(actor), params.id).first() : null;
  return json(row ? (await bugRows(env, actor, [row]))[0] : null);
}

const BUG_STATUSES = ['new', 'looking', 'fixed', 'closed'];

/** public.set_bug_report_status: the team marks a report, with an optional note, and it goes in the audit log. */
async function setBugStatus({ env, actor, request, params }) {
  return run(async () => {
    const { status = null, note = null } = await readJson(request);
    if (!canModerate(actor)) refuse('Only the support team can do that.');
    if (!BUG_STATUSES.includes(status)) refuse('Choose new, looking, fixed or closed.');
    const b = isId(params.id) ? await env.DB.prepare('select id, status, reporter_id from bug_reports where id = ?1').bind(params.id).first() : null;
    if (!b) refuse('Bug report not found.');
    const noteText = asText(note);
    // Report a bug upgrade (bug_report_v2): the reporter hears when their report is fixed.
    const v2 = (await env.DB.prepare("select enabled from community_modules where id = 'bug_report_v2'").first())?.enabled === 1 && (await gateOpen(env, 'bug_report_v2'));
    const tell = v2 && status === 'fixed' && b.status !== 'fixed' && b.reporter_id
      ? notifyStatements(env, b.reporter_id, 'feedback_update', actor.id, { detail: 'bug_fixed', link: '/help' }) : [];
    await env.DB.batch([
      env.DB.prepare('update bug_reports set status = ?2, staff_note = coalesce(?3, staff_note), updated_at = ?4 where id = ?1')
        .bind(b.id, status, noteText === null ? null : left(noteText, 2000), nowIso()),
      auditStatement(env, actor.id, 'support', `Bug report marked ${status}`, { kind: 'bug_report', target: b.id, before: { status: b.status }, after: { status } }),
      ...tell,
    ]);
    return json(null);
  });
}

// Support settings ----------------------------------------------------------------------------------------------

/** getSupportSettings: the support_settings read ("the support team reads support settings"), or null for others. */
async function readSettings({ env, actor }) {
  if (!canModerate(actor)) return json(null);
  return json(settingsOut(await settingsRow(env)));
}

/** to_jsonb(s) - 'help_text' - 'updated_at' - 'updated_by' - 'id', for the audit log. */
const auditable = (r) => ({
  model: r.model, helper_on: r.helper_on === 1, helper_name: r.helper_name,
  daily_reply_cap: r.daily_reply_cap, member_daily_cap: r.member_daily_cap, monthly_reply_cap: r.monthly_reply_cap,
});

const PG_TRUE = ['t', 'tr', 'tru', 'true', 'y', 'ye', 'yes', 'on', '1'];
const PG_FALSE = ['f', 'fa', 'fal', 'fals', 'false', 'n', 'no', 'of', 'off', '0'];
/** (text)::boolean, with Postgres's words when it can't be read. */
function pgBool(text) {
  const t = text.trim().toLowerCase();
  if (PG_TRUE.includes(t)) return 1;
  if (PG_FALSE.includes(t)) return 0;
  refuse(`invalid input syntax for type boolean: "${text}"`);
}
/** (text)::int, with Postgres's words when it can't be read or doesn't fit. */
function pgInt(text) {
  if (!/^\s*[+-]?\d+\s*$/.test(text)) refuse(`invalid input syntax for type integer: "${text}"`);
  const n = Number(text);
  if (n > 2147483647 || n < -2147483648) refuse(`value "${text}" is out of range for type integer`);
  return n;
}

/** public.save_support_settings: the Super Admin changes the help text, the helper and its limits. */
async function saveSettings({ env, actor, request }) {
  return run(async () => {
    const { settings = null } = await readJson(request, 64 * 1024);
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin changes support settings.');
    const s = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
    const old = await settingsRow(env);
    const txt = (k) => asText(s[k]);
    const nonBlank = (k) => { const v = txt(k); return v === null || btrim(v) === '' ? null : btrim(v); };
    const int = (k, cur) => (txt(k) === null ? cur : pgInt(txt(k)));
    const next = {
      help_text: txt('helpText') ?? old.help_text,
      helper_name: nonBlank('helperName') ?? old.helper_name,
      helper_on: txt('helperOn') === null ? old.helper_on : pgBool(txt('helperOn')),
      model: nonBlank('model') ?? old.model,
      daily_reply_cap: int('dailyReplyCap', old.daily_reply_cap),
      monthly_reply_cap: int('monthlyReplyCap', old.monthly_reply_cap),
      member_daily_cap: int('memberDailyCap', old.member_daily_cap),
    };
    // The support_settings check constraints.
    const allowed = chars(next.help_text) <= 20000 && chars(next.helper_name) >= 1 && chars(next.helper_name) <= 40
      && /^claude-[a-z0-9.-]{3,60}$/.test(next.model)
      && next.daily_reply_cap >= 0 && next.daily_reply_cap <= 10000 && next.monthly_reply_cap >= 0 && next.monthly_reply_cap <= 100000
      && next.member_daily_cap >= 1 && next.member_daily_cap <= 500;
    if (!allowed) refuse('One of those settings is outside what\'s allowed.');
    const keys = Object.keys(s);
    const at = nowIso();
    await env.DB.batch([
      env.DB.prepare(`insert into support_settings (id, help_text, helper_name, helper_on, model, daily_reply_cap, monthly_reply_cap, member_daily_cap, updated_at, updated_by)
        values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
        on conflict (id) do update set help_text = excluded.help_text, helper_name = excluded.helper_name, helper_on = excluded.helper_on, model = excluded.model,
          daily_reply_cap = excluded.daily_reply_cap, monthly_reply_cap = excluded.monthly_reply_cap, member_daily_cap = excluded.member_daily_cap,
          updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
        .bind(old.id ?? 1, next.help_text, next.helper_name, next.helper_on, next.model, next.daily_reply_cap, next.monthly_reply_cap, next.member_daily_cap, at, actor.id),
      auditStatement(env, actor.id, 'support', keys.includes('helpText') && keys.length === 1 ? 'Edited the help text' : 'Changed the support settings', {
        kind: 'support', target: null, before: auditable(old), after: auditable(next),
      }),
    ]);
    return json(null);
  });
}

export const supportRoutes = [
  { method: 'GET', path: '/support/help-page', module: 'support', allow: anyone, handler: helpPage },
  { method: 'GET', path: '/support/chats', module: 'support', allow: member, handler: myChats },
  { method: 'POST', path: '/support/chats', module: 'support', allow: anyone, handler: startChat },
  { method: 'GET', path: '/support/chats/:id', module: 'support', allow: member, handler: oneChat },
  { method: 'POST', path: '/support/chats/:id/messages', module: 'support', allow: anyone, handler: sendMessage },
  { method: 'POST', path: '/support/chats/:id/ask-for-person', module: 'support', allow: anyone, handler: askForPerson },
  { method: 'POST', path: '/support/chats/:id/hand-back', module: 'support', allow: anyone, handler: handBack },
  { method: 'POST', path: '/support/chats/:id/close', module: 'support', allow: anyone, handler: closeChat },
  { method: 'GET', path: '/support/inbox', module: 'support', allow: member, handler: inbox },
  { method: 'GET', path: '/support/settings', module: 'support', allow: member, handler: readSettings },
  { method: 'POST', path: '/support/settings', module: 'support', allow: anyone, handler: saveSettings },
  { method: 'GET', path: '/bug-reports', module: 'support', allow: member, handler: listBugs },
  { method: 'POST', path: '/bug-reports', module: 'support', allow: anyone, handler: fileBug },
  { method: 'GET', path: '/bug-reports/:id', module: 'support', allow: member, handler: oneBug },
  { method: 'POST', path: '/bug-reports/:id/status', module: 'support', allow: anyone, handler: setBugStatus },
];
