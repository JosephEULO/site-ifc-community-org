// The rest of Admin operations: the trash, member invites, page error reports, site health, how long data is kept and
// the daily upkeep. Piece 5 of moving the app to Cloudflare, ported one for one from 20261113110000_admin_operations.sql
// (trash_item, restore_item, purge_item and private.purge_trash_entry, resend_member_invite, cancel_member_invite,
// redeem_member_invite with the accept-invite Edge Function, report_client_error, site_health with private.health_json
// and private.health_alerts, save_retention_settings, run_retention and private.run_retention). Each route names the
// Supabase function or table read it stands in for, keeps its checks in the same order with the same words, and answers
// in the shape the function or table read returned, so the app maps rows exactly as supabaseOperations.ts does.
//
// What changed on Cloudflare:
// - Members sign in by emailed code, Google or Facebook, never a password. Opening an invite link signs the member in
//   here and now (a session, as /auth/email/verify makes one) instead of handing back a Supabase magic-link token.
// - Sending an invite again queues the email in the outbox (as lab.js queues Lab emails); the link's one-time code is
//   made when the email is sent (issueMemberInviteToken below), as on Supabase. No email sender is connected yet.
// - Ending a trashed member's sign-in deletes their data-service sessions (Supabase deleted auth.sessions).
// - "Stripe connected" in site health means the STRIPE_SECRET_KEY secret is set on the data service (the owner types
//   secrets into Cloudflare's dashboard), not a Vault id in billing_settings.
import { anyone, member, superAdmin } from '../policies.js';
import { forgetFilmStatements } from './films.js';
import { forgetLiveStatements } from './live.js';
import { forgetGuideChatsStatements } from './guides.js';
import { forgetEngagementStatements } from './engagement.js';
import { forgetChapterStatements } from './chapters.js';
import { forgetCrewStatements } from './crews.js';
import { emailEventsExist, forgetEmailEventsStatement } from './emailTracking.js';
import { forgetAccountCopiesStatements, sentCopiesExist } from './emailInsights.js';
import { json, readJson, nowIso, HttpError } from '../http.js';
import { auditStatement } from '../audit.js';
import { sha256Hex } from '../actor.js';
import { randomToken } from '../auth/crypto.js';
import { SESSION_DAYS } from '../auth/accounts.js';
import { demoOn } from '../profiles.js';
import { byIds } from '../posts.js';
import { Problems, btrim } from '../rules/profile.js';
import { memberSweepStatements } from '../memberLinks.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const later = (ms) => new Date(Date.now() + ms).toISOString();
const DAY = 86400e3;
/** Postgres left(): the first n characters (not UTF-16 units). */
const left = (s, n) => [...String(s ?? '')].slice(0, n).join('');
/** jsonb ->> : a string as it is, null for null or missing, any other value as its JSON text. */
const asText = (v) => (v === undefined || v === null ? null : typeof v === 'string' ? v : JSON.stringify(v));
const parse = (s) => { if (s == null) return null; try { return JSON.parse(s); } catch { return null; } };

/** private.is_super_admin */
const isSuperAdmin = (actor) => actor.signedIn && actor.role === 'super_admin';

/** (text)::int, with Postgres's words when it can't be read or doesn't fit. */
function pgInt(text) {
  if (!/^\s*[+-]?\d+\s*$/.test(text)) refuse(`invalid input syntax for type integer: "${text}"`);
  const n = Number(text);
  if (n > 2147483647 || n < -2147483648) refuse(`value "${text}" is out of range for type integer`);
  return n;
}

/**
 * Embedded profile columns (trasher:profiles(display_name), member:profiles(display_name, handle)), with the profiles
 * read rules: trashed members are hidden from everyone but themselves, demo people only while demo content is on.
 * A hidden or missing profile embeds as null, as PostgREST does.
 */
async function embedded(env, actor, ids, cols) {
  const rows = await byIds(env, `select id, ${cols.join(', ')}, trashed_at, is_demo from profiles where id in ({ids})`, ids);
  const demo = rows.some((r) => r.is_demo === 1) ? await demoOn(env) : false;
  const out = new Map();
  for (const r of rows) {
    if (r.trashed_at && r.id !== actor.id) continue;
    if (r.is_demo === 1 && !demo) continue;
    out.set(r.id, Object.fromEntries(cols.map((c) => [c, r[c]])));
  }
  return out;
}

// The trash ---------------------------------------------------------------------------------------------------------

const TRASH_KINDS = ['space', 'event', 'project', 'post', 'comment', 'member'];
const TABLE = { space: 'spaces', event: 'events', project: 'projects', post: 'posts', comment: 'comments', member: 'profiles' };

/** Postgres initcap() for one word or a few. */
const initcap = (s) => String(s ?? '').toLowerCase().replace(/(^|[^a-z0-9])([a-z])/g, (_m, a, b) => a + b.toUpperCase());
/** regexp_replace(body, '<[^>]*>', ' ', 'g') */
const untag = (s) => String(s ?? '').replace(/<[^>]*>/g, ' ');

/** private.trash_label: what the Trash list calls an item. */
async function trashLabel(env, kind, item) {
  let label = null;
  if (kind === 'space') {
    const s = await env.DB.prepare('select name from spaces where id = ?1').bind(item).first();
    if (s) label = 'Space: ' + s.name;
  } else if (kind === 'event') {
    const e = await env.DB.prepare('select title from events where id = ?1').bind(item).first();
    if (e) label = 'Event: ' + e.title;
  } else if (kind === 'project') {
    const p = await env.DB.prepare('select kind, title from projects where id = ?1').bind(item).first();
    if (p) label = initcap(p.kind) + ': ' + p.title;
  } else if (kind === 'post') {
    const p = await env.DB.prepare('select p.body, a.display_name from posts p join profiles a on a.id = p.author_id where p.id = ?1').bind(item).first();
    if (p) label = 'Post by ' + p.display_name + ': ' + (left(untag(p.body), 80) || '(no text)');
  } else if (kind === 'comment') {
    const c = await env.DB.prepare('select c.body, a.display_name from comments c join profiles a on a.id = c.author_id where c.id = ?1').bind(item).first();
    if (c) label = 'Comment by ' + c.display_name + ': ' + left(untag(c.body), 80);
  } else if (kind === 'member') {
    const p = await env.DB.prepare('select display_name, handle from profiles where id = ?1').bind(item).first();
    if (p) label = 'Member: ' + p.display_name + ' (@' + p.handle + ')';
  }
  return left(label ?? 'Item', 200);
}

/** private.trash_snapshot: what it was when it went in (private fields left out). */
async function trashSnapshot(env, kind, item) {
  if (kind === 'space' || kind === 'event' || kind === 'project') {
    const r = await env.DB.prepare(`select * from ${TABLE[kind]} where id = ?1`).bind(item).first();
    if (!r) return {};
    const { trashed_at: _a, trashed_by: _b, ...rest } = r;
    return rest;
  }
  if (kind === 'post') return (await env.DB.prepare('select id, author_id, space_id, body, created_at from posts where id = ?1').bind(item).first()) ?? {};
  if (kind === 'comment') return (await env.DB.prepare('select id, author_id, post_id, body, created_at from comments where id = ?1').bind(item).first()) ?? {};
  return (await env.DB.prepare('select id, handle, display_name, platform_role, tier, location, created_at from profiles where id = ?1').bind(item).first()) ?? {};
}

/**
 * public.trash_item, as checks and then statements, so cancel_member_invite can put it in its own batch. Answers the
 * new entry's id and the statements that move the item to the trash.
 */
async function trashPlan(env, actor, kind, item, note) {
  if (!isSuperAdmin(actor)) refuse('Only the Super Admin can move things to the trash.');
  if (!TRASH_KINDS.includes(kind)) refuse('That can\'t go in the trash.');
  let found = false;
  if (isId(item)) {
    if (kind === 'member') {
      const p = await env.DB.prepare('select platform_role from profiles where id = ?1 and trashed_at is null and deleted_at is null').bind(item).first();
      found = Boolean(p);
      if (found && item === actor.id) refuse('You can\'t move your own account to the trash.');
      if (found && p.platform_role === 'super_admin') refuse('A super-admin account can\'t be moved to the trash.');
    } else {
      const r = await env.DB.prepare(`select ${kind === 'space' ? 'kind' : 'id'} as k from ${TABLE[kind]} where id = ?1 and trashed_at is null`).bind(item).first();
      found = Boolean(r);
      if (found && kind === 'space' && (r.k === 'lab' || r.k === 'lounge')) refuse('Indie Film Lab and The Lounge can\'t be moved to the trash.');
    }
  }
  if (!found) refuse('Not found, or already in the trash.');

  const label = await trashLabel(env, kind, item);
  const snap = await trashSnapshot(env, kind, item);
  const why = btrim(asText(note) ?? '') || null;
  const entry = crypto.randomUUID();
  const at = nowIso();
  const out = [env.DB.prepare(`update ${TABLE[kind]} set trashed_at = ?2, trashed_by = ?3 where id = ?1`).bind(item, at, actor.id)];
  // Their sign-in sessions end while they're in the trash.
  if (kind === 'member') out.push(env.DB.prepare('delete from sessions where profile_id = ?1').bind(item));
  out.push(
    env.DB.prepare(`insert into trash_items (id, kind, item_id, label, snapshot, note, trashed_by, trashed_at, purge_after)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`).bind(entry, kind, item, label, JSON.stringify(snap), why === null ? null : left(why, 500), actor.id, at, later(30 * DAY)),
    auditStatement(env, actor.id, 'trash', 'Moved to the trash: ' + label, { kind, target: item, before: snap, detail: why, action: 'trash' }),
  );
  return { entry, statements: out };
}

/** The clear_translations triggers on the rows a purge deletes (and the posts and comments that go with them). */
const translationsOf = (env, kind, idsSql, ...binds) =>
  env.DB.prepare(`delete from content_translations where kind = '${kind}' and item_id in (${idsSql})`).bind(...binds);

/**
 * Self-tape uploads (kit module self_tape_upload, migration 0230; CAST-001): the member's own tapes, and the tapes sent
 * to their casting calls (which go with the calls), are videos in the MEDIA bucket that a row delete would leave behind
 * for ever. The erase reads their file keys and hands them on as `files` on its list of statements; the caller runs the
 * database step first and then deletes the files with eraseFiles. In the database the member's own rows go with the sweep
 * (memberLinks.js), the rows on their calls are marked removed ('gone') with no file, and their play links go. Nothing
 * before 0230 ran.
 */
async function forgetSelfTapes(env, target, tables) {
  if (!tables.has('self_tapes')) return { statements: [], files: [] };
  const theirs = 'profile_id = ?1 or call_id in (select id from casting_calls where created_by = ?1)';
  const files = (await env.DB.prepare(`select object_key from self_tapes where object_key is not null and (${theirs})`).bind(target).all()).results
    .map((r) => r.object_key).filter((k) => typeof k === 'string' && k.startsWith('self-tapes/'));
  return {
    files,
    statements: [
      env.DB.prepare(`delete from self_tape_plays where application_id in (select application_id from self_tapes where ${theirs})`).bind(target),
      env.DB.prepare(`update self_tapes set removed_at = coalesce(removed_at, ?2), removed_why = coalesce(removed_why, 'gone'), object_key = null
        where call_id in (select id from casting_calls where created_by = ?1) and profile_id <> ?1`).bind(target, nowIso()),
    ],
  };
}

/** After an erase's database step has run: delete the stored files it named (self-tapes), best effort. Answers the count. */
export async function eraseFiles(env, erase) {
  const keys = Array.isArray(erase?.files) ? erase.files : [];
  if (!keys.length || !env.MEDIA) return 0;
  let n = 0;
  for (let i = 0; i < keys.length; i += 100) {
    const chunk = keys.slice(i, i + 100);
    try { await env.MEDIA.delete(chunk); n += chunk.length; } catch (e) { console.error('erase files:', e?.message ?? e); }
  }
  return n;
}

/**
 * private.erase_account, as members.js's deleteAccount writes it on D1 (without its audit line): the member's posts,
 * comments and memberships go, the profile becomes "Deleted member", the handle is held for 90 days, and sign-in ends.
 */
export async function eraseStatements(env, target) {
  const p = await env.DB.prepare('select handle, email, display_name, deleted_at from profiles where id = ?1').bind(target).first();
  if (!p || p.deleted_at) return [];
  const name = btrim(p.display_name ?? '') || 'Member';
  const tables = new Set((await env.DB.prepare("select name from sqlite_master where type = 'table'").all()).results.map((r) => r.name));
  const ifTable = (table, ...st) => (tables.has(table) ? st : []);
  const del = (table, col = 'profile_id') => env.DB.prepare(`delete from ${table} where ${col} = ?1`).bind(target);
  const now = nowIso();
  // email_tracking: the account's and its card's email events, as members.js deleteAccount does (whatever the switch;
  // only once migration 0063 made the table). The card's first, before the card itself goes below.
  const mail = (await emailEventsExist(env)) ? [
    env.DB.prepare('delete from email_events where email in (select lower(email) from onboarding_signups where profile_id = ?1)').bind(target),
    forgetEmailEventsStatement(env, p.email),
  ] : [];
  // email_insights: the copies of emails sent to the account's and its cards' addresses (once migration 0074 ran).
  if (await sentCopiesExist(env)) mail.push(...forgetAccountCopiesStatements(env, target, p.email));
  const tapes = await forgetSelfTapes(env, target, tables);
  const out = [
    // Credits on other people's projects keep the member's name as plain text (owner, 2026-12-19), with nothing that
    // points at the account; the rows that did point at it go with the sweep below.
    ...ifTable('project_former_credits', env.DB.prepare(`insert into project_former_credits (project_id, name, role, joined_at)
      select m.project_id, ?2, m.role, m.joined_at from project_members m join projects x on x.id = m.project_id where m.profile_id = ?1 and x.owner_id <> ?1`).bind(target, name)),
    env.DB.prepare(`update films set film_people = (select json_group_array(case when json_extract(e.value, '$.member_id') = ?1
        then json_object('role', json_extract(e.value, '$.role'), 'name', coalesce(nullif(trim(json_extract(e.value, '$.name')), ''), ?2), 'member_id', null)
        else json(e.value) end) from json_each(films.film_people) e)
      where owner_id <> ?1 and json_valid(film_people) and exists (select 1 from json_each(films.film_people) e where json_extract(e.value, '$.member_id') = ?1)`).bind(target, name),
    // The audit lines stay (R-003: ids, actions and counts), but on the lines linked to her by id her email, @handle and
    // full name are scrubbed from the text: "Declined Nora Vance as …" becomes "Declined Deleted member as …" (owner,
    // 2026-12-19: remove everything). Lines about anyone else are never touched (R-003 review 6427103888).
    ...(await auditScrubStatements(env, target, p)),
    // Rows kept by email, not by id: sign-in codes and the newsletter (cards shared to the address are blanked by
    // forgetEngagementStatements, so the sharer keeps a count).
    ...ifTable('email_codes', env.DB.prepare('delete from email_codes where lower(email) = lower(?1)').bind(p.email)),
    ...ifTable('newsletter_subscribers', env.DB.prepare('delete from newsletter_subscribers where lower(email) = lower(?1)').bind(p.email)),
    ...mail,
    translationsOf(env, 'comment', 'select c.id from comments c join posts x on x.id = c.post_id where x.author_id = ?1', target),
    translationsOf(env, 'post', 'select id from posts where author_id = ?1', target),
    translationsOf(env, 'comment', 'select id from comments where author_id = ?1', target),
    del('posts', 'author_id'), del('comments', 'author_id'), del('reactions'), del('profile_reels'), del('profile_roles'), del('space_moderators'),
    del('space_members'), del('account_settings'), del('member_invites'), del('support_conversations', 'member_id'), del('member_places'), del('onboarding_signups'),
    ...forgetFilmStatements(env, target),
    ...forgetLiveStatements(env, target),
    ...forgetGuideChatsStatements(env, target),
    ...forgetEngagementStatements(env, target),
    ...forgetChapterStatements(env, target),
    ...forgetCrewStatements(env, target),
    ...tapes.statements,
    env.DB.prepare(`update lab_applications set answers = '{"removed": "Deleted with the account"}', reviewer_message = null where profile_id = ?1`).bind(target),
    env.DB.prepare('update lab_application_events set note = null where application_id in (select id from lab_applications where profile_id = ?1)').bind(target),
    del('private_handle_holds'),
    env.DB.prepare(`insert into private_handle_holds (handle, profile_id, held_until) values (?1, ?2, ?3)
      on conflict (handle) do update set profile_id = excluded.profile_id, held_until = excluded.held_until`).bind(String(p.handle).toLowerCase(), target, later(90 * DAY)),
    // trashed_at stays set (defense in depth): every place that hides a trashed member hides a deleted one too.
    env.DB.prepare(`update profiles set handle = ?2, email = ?3, display_name = 'Deleted member', pronouns = null, title = null, member_since_year = null, location = '', bio = '', avatar = null, banner = null,
      open_to_collaborate = 0, platform_role = 'member', tier = 'community', deleted_at = ?4, trashed_at = coalesce(trashed_at, ?4), trashed_by = null, updated_at = ?4 where id = ?1`)
      .bind(target, 'deleted-' + target.replace(/-/g, '').slice(0, 12), `${target}@deleted.invalid`, now),
    env.DB.prepare("delete from content_translations where kind = 'profile' and item_id = ?1").bind(target),
    env.DB.prepare('insert or ignore into account_deletions (profile_id, sign_in_removed_at) values (?1, ?2)').bind(target, now),
    del('auth_identities'), del('sessions'),
    // Every other member-linked table, from the schema (memberLinks.js): nothing of theirs is left to show again.
    ...(await memberSweepStatements(env, target)),
  ];
  // Stored files to delete once these statements have run (eraseFiles): never before, so a failed batch loses nothing.
  out.files = tapes.files;
  return out;
}

/**
 * A deleted member's name is scrubbed from audit text only when it is safe to look for: at least four characters, and
 * not a single common word ("Film", "Editor", "Studio"), which would also match ordinary text on her own lines.
 * HANDOFF names the rule; her email and @handle are always scrubbed.
 */
const COMMON_WORDS = new Set(`about after again also audio award back best beta blue camera card cast chapter city club
  code color colour comment community crew cut dark data day days deleted demo director draft dream east edit editor
  event events film films final first free gaffer gold good grant green group guest hello help home house indie invite
  just lab late light lights live lounge love main make maker media meet member members music name news night north
  open page photo picture place play post posts power press producer project projects reel rough room rose scene school
  score script short shot show silver sky sound south space spaces star story studio summer sun team test that the
  this title today video watch west what when where white winter with work world writer year young`.split(/\s+/).filter(Boolean));

const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The replacements for one deleted member's audit text, in order: email, @handle, full name (when safe; see COMMON_WORDS). */
export function auditScrubTerms(p) {
  const out = [];
  const email = String(p?.email ?? '').trim();
  if (email.length >= 3) out.push(new RegExp(escapeRe(email), 'gi'));
  const handle = String(p?.handle ?? '').trim().replace(/^@/, '');
  if (handle) out.push(new RegExp(`(?<![\\p{L}\\p{N}_])@${escapeRe(handle)}(?![\\p{L}\\p{N}_])`, 'giu'));
  const name = btrim(p?.display_name ?? '').replace(/\s+/g, ' ');
  const oneWord = !name.includes(' ');
  if (name.length >= 4 && !(oneWord && COMMON_WORDS.has(name.toLowerCase()))) {
    out.push(new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(name).replace(/ /g, '\\s+')}(?![\\p{L}\\p{N}_])`, 'gu'));
  }
  return out;
}

export function auditScrubText(text, terms) {
  let out = String(text);
  for (const re of terms) out = out.replace(re, 'Deleted member');
  return out;
}

// The audit lines linked to the member by id: she acted, she is the subject, or her id is a value in its JSON.
const LINKED_AUDIT = `select a.* from audit_log a where a.actor_id = ?1 or a.target_id = ?1
  or (a.detail like ?2 escape '\\' and exists (select 1 from json_tree(a.detail) t where t.type = 'text' and t.atom = ?1))
  or (a."before" like ?2 escape '\\' and exists (select 1 from json_tree(a."before") t where t.type = 'text' and t.atom = ?1))
  or (a."after" like ?2 escape '\\' and exists (select 1 from json_tree(a."after") t where t.type = 'text' and t.atom = ?1))`;

/**
 * Statements that scrub a deleted member's email, @handle and full name (auditScrubTerms) from the audit lines linked to
 * her by id (LINKED_AUDIT), and from no other line. In summary the text is replaced; in detail / before / after only
 * string values change, with json_set on each value's own path, so keys, numbers and the rest of the JSON stay as they
 * were. Only lines and values whose text changes are written. The statements go in the erase batch.
 */
export async function auditScrubStatements(env, target, p) {
  const terms = auditScrubTerms(p);
  if (!terms.length) return [];
  const like = '%' + String(target).replace(/[\\%_]/g, (c) => '\\' + c) + '%';
  const linked = LINKED_AUDIT;
  const out = [];
  const lines = (await env.DB.prepare(`select id, summary from (${linked})`).bind(target, like).all()).results ?? [];
  for (const l of lines) {
    if (l.summary == null) continue;
    const next = auditScrubText(l.summary, terms);
    if (next !== l.summary) out.push(env.DB.prepare('update audit_log set summary = ?2 where id = ?1').bind(l.id, next));
  }
  if (!lines.length) return out;
  const values = (await env.DB.prepare(`with l as (${linked}), c (col) as (values ('detail'), ('before'), ('after'))
    select l.id, c.col, t.fullkey, t.atom from l join c
    join json_tree(coalesce(case c.col when 'detail' then l.detail when 'before' then l."before" else l."after" end, 'null')) t
    where t.type = 'text'`).bind(target, like).all()).results ?? [];
  const sets = new Map();
  for (const v of values) {
    const next = auditScrubText(v.atom, terms);
    if (next === v.atom) continue;
    const key = `${v.id}\u0000${v.col}`;
    if (!sets.has(key)) sets.set(key, { id: v.id, col: v.col, pairs: [] });
    sets.get(key).pairs.push(v.fullkey, next);
  }
  for (const { id, col, pairs } of sets.values()) {
    // D1 binds at most 100 values a statement: forty paths and values each, plus the id.
    for (let i = 0; i < pairs.length; i += 80) {
      const chunk = pairs.slice(i, i + 80);
      const args = chunk.map((_, j) => `?${j + 2}`).join(', ');
      out.push(env.DB.prepare(`update audit_log set "${col}" = json_set("${col}", ${args}) where id = ?1`).bind(id, ...chunk));
    }
  }
  return out;
}

/** private.purge_trash_entry: the item goes for good, and the entry keeps only that it was removed. */
async function purgeStatements(env, t, at) {
  const out = [];
  const id = t.item_id;
  if (t.kind === 'space') {
    // Its events and projects were hidden with it, so they go with it.
    out.push(
      translationsOf(env, 'event', 'select id from events where space_id = ?1', id),
      translationsOf(env, 'project', 'select id from projects where space_id = ?1', id),
      translationsOf(env, 'comment', "select c.id from comments c join posts x on x.id = c.post_id join spaces s on s.id = x.space_id where s.id = ?1 and s.kind = 'group'", id),
      translationsOf(env, 'post', "select x.id from posts x join spaces s on s.id = x.space_id where s.id = ?1 and s.kind = 'group'", id),
      env.DB.prepare('delete from events where space_id = ?1').bind(id),
      env.DB.prepare('delete from projects where space_id = ?1').bind(id),
      env.DB.prepare("delete from spaces where id = ?1 and kind = 'group'").bind(id),
    );
  } else if (t.kind === 'event' || t.kind === 'project') {
    out.push(translationsOf(env, t.kind, '?1', id), env.DB.prepare(`delete from ${TABLE[t.kind]} where id = ?1`).bind(id));
  } else if (t.kind === 'post') {
    out.push(
      translationsOf(env, 'comment', 'select id from comments where post_id = ?1', id),
      translationsOf(env, 'post', '?1', id),
      env.DB.prepare('delete from posts where id = ?1').bind(id),
    );
  } else if (t.kind === 'comment') {
    out.push(translationsOf(env, 'comment', '?1', id), env.DB.prepare('delete from comments where id = ?1').bind(id));
  } else if (t.kind === 'member') {
    const erase = await eraseStatements(env, id);
    out.push(...erase);
    out.files = erase.files;
  }
  out.push(env.DB.prepare(`update trash_items set purged_at = ?2, snapshot = '{"removed":true}' where id = ?1`).bind(t.id, at));
  return out;
}

const TRASH_COLUMNS = 'id, kind, item_id, label, note, trashed_at, purge_after, trashed_by';

/** TRASH_SELECT: the columns with trasher:profiles!trash_items_trashed_by_fkey(display_name). */
async function trashRows(env, actor, rows) {
  const who = await embedded(env, actor, rows.map((r) => r.trashed_by), ['display_name']);
  return rows.map(({ trashed_by: by, ...r }) => ({ ...r, trasher: by ? who.get(by) ?? null : null }));
}

/** listTrash: the trash_items read ("the Super Admin sees the trash"), open entries, newest first. Others see none. */
async function listTrash({ env, actor }) {
  if (!isSuperAdmin(actor)) return json([]);
  const rows = (await env.DB.prepare(`select ${TRASH_COLUMNS} from trash_items where restored_at is null and purged_at is null order by trashed_at desc`).all()).results;
  return json(await trashRows(env, actor, rows));
}

/** One trash entry (the trash_items read by id, .single()): the row, or null. */
async function oneTrash({ env, actor, params }) {
  const row = isSuperAdmin(actor) && isId(params.id) ? await env.DB.prepare(`select ${TRASH_COLUMNS} from trash_items where id = ?1`).bind(params.id).first() : null;
  return json(row ? (await trashRows(env, actor, [row]))[0] : null);
}

/** public.trash_item: answers the new entry's id. */
async function trashItem({ env, actor, request }) {
  return run(async () => {
    const { kind = null, item = null, note = null } = await readJson(request);
    const plan = await trashPlan(env, actor, kind, item, note);
    await env.DB.batch(plan.statements);
    return json(plan.entry);
  });
}

const openEntry = (env, id) => (isId(id) ? env.DB.prepare('select * from trash_items where id = ?1').bind(id).first() : null);
const isOpen = (t) => t && !t.restored_at && !t.purged_at;

/** public.restore_item */
async function restoreItem({ env, actor, params }) {
  return run(async () => {
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin can restore from the trash.');
    const t = await openEntry(env, params.id);
    if (!isOpen(t)) refuse('That isn\'t in the trash any more.');
    const at = nowIso();
    await env.DB.batch([
      env.DB.prepare(`update ${TABLE[t.kind]} set trashed_at = null, trashed_by = null where id = ?1`).bind(t.item_id),
      env.DB.prepare('update trash_items set restored_at = ?2, restored_by = ?3 where id = ?1').bind(t.id, at, actor.id),
      auditStatement(env, actor.id, 'trash', 'Restored from the trash: ' + t.label, { kind: t.kind, target: t.item_id, after: parse(t.snapshot), action: 'restore' }),
    ]);
    return json(null);
  });
}

/** public.purge_item */
async function purgeItem({ env, actor, params }) {
  return run(async () => {
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin can delete things for good.');
    const t = await openEntry(env, params.id);
    if (!isOpen(t)) refuse('That isn\'t in the trash any more.');
    const purge = await purgeStatements(env, t, nowIso());
    await env.DB.batch([
      ...purge,
      auditStatement(env, actor.id, 'trash', 'Deleted for good: ' + t.label, { kind: t.kind, target: t.item_id, action: 'purge' }),
    ]);
    await eraseFiles(env, purge);
    return json(null);
  });
}

// Member invites ----------------------------------------------------------------------------------------------------

/** private.queue_email: one email waiting in the outbox (nothing is sent until an email service is connected). */
const queueEmail = (env, template, recipient, data, at) => env.DB.prepare(`insert into email_outbox (template, profile_id, application_id, data, created_at)
  select ?1, p.id, null, json_patch(json_object('firstName', coalesce(nullif(trim(substr(trim(p.display_name), 1, instr(trim(p.display_name) || ' ', ' ') - 1)), ''), 'there')), ?3), ?4
  from profiles p where p.id = ?2 and p.deleted_at is null and p.is_ai = 0`).bind(template, recipient, JSON.stringify(data ?? {}), at);

const nameOf = async (env, id) => (await env.DB.prepare('select display_name from profiles where id = ?1').bind(id).first())?.display_name ?? null;

/** listMemberInvites: the member_invites read ("the Super Admin sees invites"), newest first, with member:profiles(display_name, handle). */
async function listInvites({ env, actor }) {
  if (!isSuperAdmin(actor)) return json([]);
  const rows = (await env.DB.prepare('select profile_id, created_at, expires_at, send_count, accepted_at, cancelled_at from member_invites order by created_at desc').all()).results;
  const who = await embedded(env, actor, rows.map((r) => r.profile_id), ['display_name', 'handle']);
  return json(rows.map((r) => ({ ...r, member: who.get(r.profile_id) ?? null })));
}

/** public.resend_member_invite: the old link stops working and a new invite email waits in the outbox. */
async function resendInvite({ env, actor, params }) {
  return run(async () => {
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin sends invites.');
    const id = params.id;
    if (!(isId(id) && await env.DB.prepare('select 1 from member_invites where profile_id = ?1 and accepted_at is null').bind(id).first())) {
      refuse('There\'s no invite waiting for this member.');
    }
    if (await env.DB.prepare('select 1 from profiles where id = ?1 and trashed_at is not null').bind(id).first()) refuse('Restore the member from the trash first.');
    const at = nowIso();
    await env.DB.batch([
      env.DB.prepare('update member_invites set cancelled_at = null, token_hash = null where profile_id = ?1').bind(id),
      env.DB.prepare("update email_outbox set status = 'cancelled', last_error = 'Replaced by a new invite' where profile_id = ?1 and template = 'member_invite' and status = 'queued'").bind(id),
      queueEmail(env, 'member_invite', id, { inviterName: await nameOf(env, actor.id), again: true }, at),
      auditStatement(env, actor.id, 'member', 'Sent the email invite again to ' + (await nameOf(env, id)), { kind: 'member', target: id, action: 'invite_resend' }),
    ]);
    return json(null);
  });
}

/** public.cancel_member_invite: the invite stops, its waiting email is cancelled, and the member goes in the trash. */
async function cancelInvite({ env, actor, params }) {
  return run(async () => {
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin cancels invites.');
    const id = params.id;
    if (!(isId(id) && await env.DB.prepare('select 1 from member_invites where profile_id = ?1 and accepted_at is null and cancelled_at is null').bind(id).first())) {
      refuse('There\'s no invite waiting for this member.');
    }
    const name = await nameOf(env, id);
    const at = nowIso();
    const first = [
      env.DB.prepare('update member_invites set cancelled_at = ?2, token_hash = null where profile_id = ?1').bind(id, at),
      env.DB.prepare("update email_outbox set status = 'cancelled', last_error = 'Invite cancelled' where profile_id = ?1 and template = 'member_invite' and status = 'queued'").bind(id),
      auditStatement(env, actor.id, 'member', 'Cancelled the email invite to ' + name, { kind: 'member', target: id, action: 'invite_cancel' }),
    ];
    const plan = await trashPlan(env, actor, 'member', id, 'Invite cancelled before it was used');
    await env.DB.batch([...first, ...plan.statements]);
    return json(null);
  });
}

const INVITE_CODE = /^[A-Za-z0-9_-]{20,100}$/;

/**
 * public.redeem_member_invite with the accept-invite Edge Function: anyone holding the emailed code. The code works
 * once, for 7 days, and not after the Super Admin cancels it. On Cloudflare the member is signed in right here: the
 * answer carries a new session ({ token, expiresAt }), as /auth/email/verify answers, in the same batch that marks the
 * invite used. They sign in later by emailed code, Google or Facebook (no passwords).
 */
async function acceptInvite({ env, request }) {
  return run(async () => {
    const { code = null } = await readJson(request);
    const text = String(code ?? '');
    if (!INVITE_CODE.test(text)) refuse('This invite link isn’t valid. Ask for a new one.');
    const i = await env.DB.prepare('select * from member_invites where token_hash = ?1').bind(await sha256Hex(text)).first();
    if (!i) refuse('This invite link isn\'t valid. Ask for a new one.');
    if (i.cancelled_at) refuse('This invite was cancelled.');
    if (i.accepted_at) refuse('This invite was already used. Sign in instead.');
    if (i.expires_at && i.expires_at < nowIso()) refuse('This invite link has expired. Ask for a new one.');
    const p = await env.DB.prepare('select trashed_at, deleted_at, is_ai, is_demo from profiles where id = ?1').bind(i.profile_id).first();
    if (p?.trashed_at) refuse('This invite was cancelled.');
    // accept-invite: an account with no email to sign in with (here: a deleted account, a demo person or an AI guide,
    // who never sign in) can't take the invite.
    if (!p || p.deleted_at || p.is_ai === 1 || p.is_demo === 1) return fail('This invite can’t be used any more. Ask for a new one.', 410);
    const token = randomToken(32);
    const expiresAt = later(SESSION_DAYS * DAY);
    await env.DB.batch([
      env.DB.prepare('update member_invites set accepted_at = ?2, token_hash = null where profile_id = ?1').bind(i.profile_id, nowIso()),
      auditStatement(env, i.profile_id, 'member', 'Accepted the email invite', { kind: 'member', target: i.profile_id, action: 'invite_accept' }),
      env.DB.prepare('insert into sessions (token_hash, profile_id, expires_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), i.profile_id, expiresAt),
    ]);
    return json({ result: 'ok', token, expiresAt });
  });
}

/**
 * public.issue_member_invite_token, for the email sender once it moves (not a route): a fresh one-time code for the
 * member's invite link, good for 7 days. Only its SHA-256 is kept. Answers null when no invite is waiting.
 */
export async function issueMemberInviteToken(env, memberId) {
  const code = randomToken(32);
  const at = nowIso();
  const r = await env.DB.prepare(`update member_invites set token_hash = ?2, token_issued_at = ?3, expires_at = ?4, send_count = send_count + 1
    where profile_id = ?1 and accepted_at is null and cancelled_at is null`).bind(memberId, await sha256Hex(code), at, later(7 * DAY)).run();
  return r.meta.changes ? code : null;
}

// Page errors -------------------------------------------------------------------------------------------------------

/**
 * public.report_client_error: anyone, signed in or not. The same message on the same page within an hour counts as
 * once more; at most 500 new reports an hour. It never fails loudly: every answer is null with status 200.
 */
async function reportClientError({ env, actor, request }) {
  try {
    const b = await readJson(request, 32 * 1024);
    const m = left(btrim(asText(b.message) ?? ''), 500);
    const pg = left((asText(b.page) ?? '').replace(/[?#][\s\S]*$/, ''), 300);
    if (m === '') return json(null);
    const at = nowIso();
    const again = await env.DB.prepare(`update client_errors set times = times + 1, last_at = ?3
      where id = (select e.id from client_errors e where e.message = ?1 and coalesce(e.page, '') = ?2 and e.last_at > ?4 order by e.last_at desc limit 1)`)
      .bind(m, pg, at, ago(3600e3)).run();
    if (again.meta.changes) return json(null);
    const hour = await env.DB.prepare('select count(*) as n from client_errors where first_at > ?1').bind(ago(3600e3)).first();
    if (hour.n >= 500) return json(null);
    const stack = asText(b.stack);
    const browser = asText(b.browser);
    const version = asText(b.app_version);
    await env.DB.prepare(`insert into client_errors (profile_id, message, stack, page, browser, app_version, first_at, last_at)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)`).bind(actor.signedIn ? actor.id : null, m, stack === null ? null : left(stack, 4000), pg === '' ? null : pg,
      browser === null ? null : left(browser, 300), version === null ? null : left(version, 60), at).run();
  } catch (e) {
    // Too large or unreadable is dropped quietly; anything else is logged, never answered.
    if (!(e instanceof HttpError)) console.error('report_client_error', e);
  }
  return json(null);
}

// Site health and how long data is kept -----------------------------------------------------------------------------

/** The single retention_settings row. Supabase's migration always made it; here a missing row reads as that default. */
const DEFAULT_RETENTION = {
  id: 1, notifications_read_days: 90, notifications_unread_days: 365, emails_days: 90, support_days: 365, bug_reports_days: 365,
  client_errors_days: 30, stripe_events_days: 400, audit_days: null, updated_at: null, updated_by: null,
};
const retentionRow = async (env) => (await env.DB.prepare('select * from retention_settings order by id desc limit 1').first()) ?? DEFAULT_RETENTION;
/** to_jsonb(r) - 'updated_at' - 'updated_by' - 'id' */
const retentionValues = ({ id: _i, updated_at: _a, updated_by: _b, ...r }) => r;

/** private.health_json */
async function healthJson(env) {
  const one = async (sql, ...binds) => Object.values((await env.DB.prepare(sql).bind(...binds).first()) ?? { v: null })[0];
  const day = ago(DAY);
  return {
    errors24h: Number((await one('select coalesce(sum(times), 0) as v from client_errors where last_at > ?1', day)) ?? 0),
    errorKinds24h: await one('select count(*) as v from client_errors where last_at > ?1', day),
    emailsWaiting: await one("select count(*) as v from email_outbox where status = 'queued'"),
    emailsOldestWaitingAt: await one("select min(created_at) as v from email_outbox where status = 'queued'"),
    emailsFailed7d: await one("select count(*) as v from email_outbox where status = 'failed' and created_at > ?1", ago(7 * DAY)),
    lastBackupAt: await one('select max(at) as v from backup_runs where ok = 1'),
    lastBackupFailedAt: await one('select max(at) as v from backup_runs where ok = 0'),
    lastUpkeepAt: await one('select max(at) as v from retention_runs'),
    labWaiting: await one("select count(*) as v from lab_applications where status = 'pending'"),
    reportsOpen: await one("select count(*) as v from reports where status = 'open'"),
    bugsOpen: await one("select count(*) as v from bug_reports where status in ('new', 'looking')"),
    supportWaiting: await one("select count(*) as v from support_conversations where status = 'open' and wants_person = 1"),
    trashItems: await one('select count(*) as v from trash_items where restored_at is null and purged_at is null'),
    // On Cloudflare the Stripe secret is a data-service secret the owner sets in the dashboard; nothing of it is read.
    stripeConnected: typeof env.STRIPE_SECRET_KEY === 'string' && env.STRIPE_SECRET_KEY.trim() !== '',
    helperOn: ((await one('select helper_on as v from support_settings order by id desc limit 1')) ?? 0) === 1,
  };
}

/** private.health_alerts */
function healthAlerts(h) {
  const longAgo = (iso, ms) => iso != null && iso < ago(ms);
  return [
    h.errors24h >= 50 ? `${h.errors24h} errors reported in the last day.` : null,
    h.emailsFailed7d > 0 ? `${h.emailsFailed7d} emails failed to send this week.` : null,
    longAgo(h.emailsOldestWaitingAt, DAY) ? 'Emails have been waiting to send for over a day.' : null,
    h.lastBackupAt == null ? 'No nightly backup has been recorded yet.' : longAgo(h.lastBackupAt, 36 * 3600e3) ? 'The last good backup is more than a day and a half old.' : null,
    h.lastUpkeepAt == null || longAgo(h.lastUpkeepAt, 36 * 3600e3) ? 'The daily upkeep hasn\'t run in the last day and a half.' : null,
  ].filter(Boolean);
}

/** public.site_health: the Super Admin's health page. */
async function siteHealth({ env, actor }) {
  return run(async () => {
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin sees site health.');
    const h = await healthJson(env);
    const { id: _i, updated_by: _u, ...retention } = await retentionRow(env);
    const errors = (await env.DB.prepare('select * from client_errors order by last_at desc limit 50').all()).results;
    const runs = (await env.DB.prepare('select * from retention_runs order by at desc limit 10').all()).results;
    const usage = (await env.DB.prepare("select * from ai_usage where feature = 'support' order by day desc limit 31").all()).results;
    return json({
      ...h,
      alerts: healthAlerts(h),
      retention,
      recentErrors: errors.map((e) => ({ id: e.id, message: e.message, page: e.page, times: e.times, lastAt: e.last_at, firstAt: e.first_at, appVersion: e.app_version })),
      upkeepRuns: runs.map((r) => ({ at: r.at, byHand: r.by_hand === 1, removed: parse(r.removed) ?? {} })),
      aiUsage: usage.map((u) => ({ day: u.day, calls: u.calls, inputTokens: u.input_tokens, outputTokens: u.output_tokens })),
    });
  });
}

/** The retention_settings read ("the Super Admin sees retention settings"): the row, or null for anyone else. */
async function readRetention({ env, actor }) {
  return json(isSuperAdmin(actor) ? await retentionRow(env) : null);
}

const RETENTION_KEYS = [
  ['notificationsReadDays', 'notifications_read_days', 7, 3650], ['notificationsUnreadDays', 'notifications_unread_days', 30, 3650],
  ['emailsDays', 'emails_days', 7, 3650], ['supportDays', 'support_days', 30, 3650], ['bugReportsDays', 'bug_reports_days', 30, 3650],
  ['clientErrorsDays', 'client_errors_days', 7, 365], ['stripeEventsDays', 'stripe_events_days', 90, 3650],
];

/** public.save_retention_settings: the Super Admin changes how long things are kept. */
async function saveRetention({ env, actor, request }) {
  return run(async () => {
    const { settings = null } = await readJson(request);
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin changes how long things are kept.');
    const s = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
    const old = await retentionRow(env);
    const next = { ...old };
    for (const [key, col] of RETENTION_KEYS) {
      const t = asText(s[key]);
      if (t !== null) next[col] = pgInt(t);
    }
    if (Object.prototype.hasOwnProperty.call(s, 'auditDays')) {
      const t = asText(s.auditDays);
      next.audit_days = t === null ? null : pgInt(t);
    }
    // The retention_settings check constraints.
    const allowed = RETENTION_KEYS.every(([, col, lo, hi]) => next[col] >= lo && next[col] <= hi)
      && (next.audit_days === null || (next.audit_days >= 365 && next.audit_days <= 3650));
    if (!allowed) refuse('One of those numbers is outside what\'s allowed.');
    const at = nowIso();
    await env.DB.batch([
      env.DB.prepare(`insert into retention_settings (id, notifications_read_days, notifications_unread_days, emails_days, support_days, bug_reports_days,
          client_errors_days, stripe_events_days, audit_days, updated_at, updated_by) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
        on conflict (id) do update set notifications_read_days = excluded.notifications_read_days, notifications_unread_days = excluded.notifications_unread_days,
          emails_days = excluded.emails_days, support_days = excluded.support_days, bug_reports_days = excluded.bug_reports_days,
          client_errors_days = excluded.client_errors_days, stripe_events_days = excluded.stripe_events_days, audit_days = excluded.audit_days,
          updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
        .bind(old.id ?? 1, next.notifications_read_days, next.notifications_unread_days, next.emails_days, next.support_days, next.bug_reports_days,
          next.client_errors_days, next.stripe_events_days, next.audit_days, at, actor.id),
      auditStatement(env, actor.id, 'operations', 'Changed how long data is kept', { before: retentionValues(old), after: retentionValues(next), action: 'retention_change' }),
    ]);
    return json(null);
  });
}

/**
 * What one upkeep run deletes, after the trash that is due: one entry per table and rule, shared by runUpkeep (delete)
 * and previewUpkeep (count). counted: the run records its count in retention_runs (as before; the two tidy-ups of the
 * upkeep's own bookkeeping are not counted there). Audit lines only when audit_days is set (audit lines written by the
 * Worker itself, sign-ins, have no `at`, only created_at).
 */
export function retentionSweeps(r, now = Date.now()) {
  const daysAgo = (n) => new Date(now - n * DAY).toISOString();
  const list = [
    { key: 'notificationsRead', table: 'notifications', where: 'read_at is not null and created_at < ?1', binds: [daysAgo(r.notifications_read_days)], counted: true },
    { key: 'notificationsOld', table: 'notifications', where: 'created_at < ?1', binds: [daysAgo(r.notifications_unread_days)], counted: true },
    { key: 'emails', table: 'email_outbox', where: "status in ('sent', 'cancelled', 'failed') and created_at < ?1", binds: [daysAgo(r.emails_days)], counted: true },
    { key: 'supportChats', table: 'support_conversations', where: "status = 'closed' and closed_at < ?1", binds: [daysAgo(r.support_days)], counted: true },
    { key: 'bugReports', table: 'bug_reports', where: "status in ('fixed', 'closed') and updated_at < ?1", binds: [daysAgo(r.bug_reports_days)], counted: true },
    { key: 'errorReports', table: 'client_errors', where: 'last_at < ?1', binds: [daysAgo(r.client_errors_days)], counted: true },
    { key: 'stripeEvents', table: 'stripe_events', where: 'received_at < ?1', binds: [daysAgo(r.stripe_events_days)], counted: true },
    { key: 'trashStubs', table: 'trash_items', where: 'purged_at < ?1', binds: [daysAgo(90)], counted: false },
    { key: 'upkeepRuns', table: 'retention_runs', where: 'at < ?1', binds: [daysAgo(365)], counted: false },
  ];
  if (r.audit_days !== null && r.audit_days !== undefined) {
    list.push({ key: 'auditLines', table: 'audit_log', where: 'coalesce(at, created_at) < ?1', binds: [daysAgo(r.audit_days)], counted: true });
  }
  return list;
}

/**
 * The upkeep's dry run (audit M5, the rehearsal): what runUpkeep would remove right now, per table, without changing
 * anything. Counts only (and the due trash by kind), never names or content. The real run's own counts may differ by
 * what changes in between, and notifications are counted by both rules (a read notification past 365 days is in both).
 */
export async function previewUpkeep(env) {
  const r = await retentionRow(env);
  const at = nowIso();
  const due = (await env.DB.prepare(`select kind, count(*) as n from trash_items where restored_at is null and purged_at is null and purge_after <= ?1
    group by kind order by kind`).bind(at).all()).results;
  const wouldRemove = { trash: due.reduce((n, row) => n + Number(row.n), 0) };
  const rules = [];
  for (const s of retentionSweeps(r, Date.parse(at))) {
    const n = Number((await env.DB.prepare(`select count(*) as n from ${s.table} where ${s.where}`).bind(...s.binds).first())?.n ?? 0);
    wouldRemove[s.key] = n;
    rules.push({ key: s.key, table: s.table, olderThan: s.binds[0], n });
  }
  const { id: _i, updated_by: _u, ...retention } = r;
  return { at, retention, wouldRemove, trashDueByKind: Object.fromEntries(due.map((row) => [row.kind, Number(row.n)])), rules };
}

/** GET /upkeep/preview: the dry run, for the Super Admin only. A read: it changes nothing and works while paused. */
async function previewUpkeepNow({ env, actor }) {
  return run(async () => {
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin sees the upkeep preview.');
    return json(await previewUpkeep(env));
  });
}

/**
 * private.run_retention: trash past its 30 days goes for good, then old data under the retention settings, in one
 * batch. The run's counts are written into its retention_runs row inside the same batch with SQLite's changes()
 * (rows each delete removed itself, not rows that went with them, like Postgres's row_count). Answers the counts.
 * Exported for the scheduled upkeep once it moves (byHand false, no actor).
 */
export async function runUpkeep(env, { byHand = false, actorId = null } = {}) {
  const r = await retentionRow(env);
  const at = nowIso();
  const due = (await env.DB.prepare('select * from trash_items where restored_at is null and purged_at is null and purge_after <= ?1').bind(at).all()).results;
  const out = [];
  const files = [];
  for (const t of due) { const purge = await purgeStatements(env, t, at); out.push(...purge); files.push(...(purge.files ?? [])); }
  out.push(env.DB.prepare('insert into retention_runs (at, by_hand, removed) values (?1, ?2, ?3)').bind(at, byHand ? 1 : 0, JSON.stringify({ trash: due.length })));
  const counted = [];
  const sweep = (key, sql, ...binds) => {
    counted.push([key, out.length]);
    out.push(env.DB.prepare(sql).bind(...binds),
      env.DB.prepare(`update retention_runs set removed = json_set(removed, '$.${key}', changes()) where id = (select max(id) from retention_runs)`));
  };
  for (const s of retentionSweeps(r)) {
    const sql = `delete from ${s.table} where ${s.where}`;
    if (s.counted) sweep(s.key, sql, ...s.binds); else out.push(env.DB.prepare(sql).bind(...s.binds));
  }
  if (byHand) {
    out.push(env.DB.prepare(`insert into audit_log (actor_id, area, action, detail, created_at, at, summary, after)
      select ?1, 'operations', 'upkeep', '{}', ?2, ?2, 'Ran the data upkeep by hand', removed from retention_runs where id = (select max(id) from retention_runs)`).bind(actorId, nowIso()));
  }
  const res = await env.DB.batch(out);
  await eraseFiles(env, { files });
  const removed = { trash: due.length };
  for (const [key, i] of counted) removed[key] = res[i].meta.changes ?? 0;
  return removed;
}

/** public.run_retention, by hand from Admin: the Super Admin only. */
async function runUpkeepNow({ env, actor }) {
  return run(async () => {
    if (!isSuperAdmin(actor)) refuse('Only the Super Admin runs the upkeep.');
    return json(await runUpkeep(env, { byHand: true, actorId: actor.id }));
  });
}

// Routes ------------------------------------------------------------------------------------------------------------

export const operationsRoutes = [
  { method: 'GET', path: '/trash', module: 'operations', allow: member, handler: listTrash },
  { method: 'POST', path: '/trash', module: 'operations', allow: anyone, handler: trashItem },
  { method: 'GET', path: '/trash/:id', module: 'operations', allow: member, handler: oneTrash },
  { method: 'POST', path: '/trash/:id/restore', module: 'operations', allow: anyone, handler: restoreItem },
  { method: 'POST', path: '/trash/:id/purge', module: 'operations', allow: anyone, handler: purgeItem },
  { method: 'GET', path: '/member-invites', module: 'operations', allow: member, handler: listInvites },
  { method: 'POST', path: '/member-invites/accept', module: 'operations', allow: anyone, handler: acceptInvite },
  { method: 'POST', path: '/member-invites/:id/resend', module: 'operations', allow: anyone, handler: resendInvite },
  { method: 'POST', path: '/member-invites/:id/cancel', module: 'operations', allow: anyone, handler: cancelInvite },
  { method: 'POST', path: '/client-errors', module: 'operations', allow: anyone, handler: reportClientError },
  { method: 'GET', path: '/site-health', module: 'operations', allow: member, handler: siteHealth },
  { method: 'GET', path: '/retention', module: 'operations', allow: member, handler: readRetention },
  { method: 'POST', path: '/retention', module: 'operations', allow: anyone, handler: saveRetention },
  { method: 'POST', path: '/upkeep/run', module: 'operations', allow: anyone, handler: runUpkeepNow },
  { method: 'GET', path: '/upkeep/preview', module: 'operations', allow: superAdmin, handler: previewUpkeepNow },
];

