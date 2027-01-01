// member_notice_emails (NOTICE-001; owner, Dec 28, 2026: "add those emails ... we want to engage them"): an email to a member
// who is away when someone messages them, asks to connect, comments on or answers a post, mentions them, leaves feedback on a
// film, or likes something of theirs. The switch starts off, and a missing row reads off.
//
// Kind to inboxes. The job notice-emails (every 10 minutes) looks at what each member has not seen yet and queues one email
// for all of it, never one each:
//   * WAIT_MS: something must sit unseen for 15 minutes first, so nobody is emailed about a page they are looking at;
//   * never while they have the site open (presence.js), asked when it is queued and again when it is sent, unless it has
//     sat there for HELD_MS: a tab left open all day;
//   * GAP_MS between two emails to the same member, and at most DAY_MAX in 24 hours;
//   * likes alone make an email at most once a day, and so does somebody writing again when their last message, still
//     unread, was already told; otherwise both ride along with the next one;
//   * nothing is told twice, and nothing older than WINDOW_MS or from before the switch was turned on is told at all;
//   * it stops while ROOM_KEPT or fewer of today's emails are left, so it never uses up the day the sign-in codes need.
//
// Who and what, checked when the email is queued and again in the minute it is sent (a message read in between, a comment
// taken down, a new block or the member's own setting cancels it): real people only, on both sides (never an AI guide, a demo
// account, a deleted, hibernated or suspended one); never across a block, either way; the member's own notification choices
// (Settings) and their choice for these emails (account_settings.email_notices). Names and fixed words only. The text of a
// message or of anybody else's comment never goes in an email; a few words of the member's own post can.
//
// Every email has an unsubscribe link: the page asks first, mail apps' own button acts at once (RFC 8058). Both work whatever
// the switch says.
import { anyone } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { sha256Hex } from '../actor.js';
import { moduleOn, commentReactionsOn, memberNoticeEmailsOn } from '../modules.js';
import { openPages } from '../presence.js';
import { brandedEmail, cleanTitle, trimSlash, DEFAULT_SIGNATURE } from '../emailLayout.js';
import { signatureAreaBlock } from '../emailSignatureArea.js';
import { ORIGINAL_LANGS } from '../words/index.js';
import { dirAttr, forScript, htmlLang } from '../words/script.js';
import { fullStop, noticeWords } from './noticeEmailWords.js';

const MINUTE = 60e3;
const HOUR = 60 * MINUTE;
export const WAIT_MS = 15 * MINUTE;
export const HELD_MS = 3 * HOUR;
export const GAP_MS = 4 * HOUR;
export const DAY_MAX = 3;
export const LIKES_WAIT_MS = 2 * HOUR;
export const LIKES_GAP_MS = 24 * HOUR;
export const WINDOW_MS = 72 * HOUR;
/** News this fresh waits for the next look: its time is taken before it is saved, so it may not all be there yet. */
const SETTLE_MS = 5e3;
export const ROOM_KEPT = 100;
/** At most this many emails queued in one run; the rest wait ten minutes. Few, because send-emails runs every minute and
 *  each of these is read again before it goes. */
export const RUN_MAX = 20;
const KEEP_LOG_MS = 30 * 24 * HOUR;
const KEEP_TOKENS_MS = 400 * 24 * HOUR;

export const NOTICE_TEMPLATE = 'member_notices';
export const NOTICE_CHOICES = ['all', 'no_likes', 'off'];
const LIKES = new Set(['reaction', 'comment_like']);
/** The order the kinds are listed in: a person waiting for an answer first, likes last. */
const ORDER = ['message', 'connection_request', 'mention', 'answer', 'reply', 'film_feedback', 'reaction', 'comment_like'];

const before = (at, ms) => new Date(at.getTime() - ms).toISOString();

// What a member has not seen yet --------------------------------------------------------------------------------------------

/** Real people the member could hear from: a and m are the two profiles. */
const PEOPLE = `m.deleted_at is null and m.trashed_at is null and m.is_ai = 0 and coalesce(m.is_demo, 0) = 0 and coalesce(m.email, '') <> ''
  and a.deleted_at is null and a.trashed_at is null and a.is_ai = 0 and coalesce(a.is_demo, 0) = 0
  and not exists (select 1 from member_blocks b where (b.blocker_id = m.id and b.blocked_id = a.id) or (b.blocker_id = a.id and b.blocked_id = m.id))`;
/** The post is still there, and the member can still open it. */
const POST_OPEN = `po.id is not null and po.hidden_at is null and po.trashed_at is null
  and (po.space_id is null or not exists (select 1 from spaces sp where sp.id = po.space_id and sp.trashed_at is not null))
  and (po.visibility <> 'space' or po.author_id = m.id or exists (select 1 from space_members sm where sm.space_id = po.space_id and sm.profile_id = m.id))`;

/** What the member's last email covered: its newest notification, and its time. ?4: the log row being sent. */
const TOLD = (who, column) => `coalesce((select max(e.${column}) from member_notice_emails e where e.profile_id = ${who} and e.id <> ?4), ${column === 'through_id' ? 0 : "''"})`;

/**
 * Everything unseen that may go in an email, oldest first: rows { profile_id, member_name, kind, actor_id, actor, target, path,
 * own_text, created_at, again }. member: only theirs. except: the log row being sent, so it doesn't hide its own news.
 *
 * Messages are read from the conversations, not from notifications: chat.js makes one notification for each unread stretch,
 * so somebody writing again to a member who hasn't opened the first message makes none. again: an earlier message of theirs,
 * still unread, was in an email already. A member who marked the notice read, archived the conversation or deleted the
 * message for themselves has seen it.
 *
 * A notification is told when it is under both marks. The id alone isn't enough: a deleted newest row (a like taken back)
 * gives its id to the next one.
 */
async function unseen(env, { since, upTo, at, member = null, except = '' }) {
  const [messages, connections, commentLikes] = await Promise.all([moduleOn(env, 'messages'), moduleOn(env, 'connections'), commentReactionsOn(env)]);
  const until = before(at, SETTLE_MS);
  const notices = (await env.DB.prepare(`select n.profile_id, m.display_name as member_name, n.kind, n.actor_id, a.display_name as actor, n.post_id, n.link, n.created_at,
      case when po.author_id = m.id then coalesce(nullif(po.title, ''), po.body) end as own_text
    from notifications n
      join profiles m on m.id = n.profile_id
      join account_settings s on s.profile_id = m.id
      join profiles a on a.id = n.actor_id
      left join posts po on po.id = n.post_id
      left join comments c on c.id = n.comment_id
    where n.read_at is null and n.created_at > ?1 and n.created_at <= ?6 and n.id <= ?2 and (?3 is null or n.profile_id = ?3)
      and (n.id > ${TOLD('n.profile_id', 'through_id')} or n.created_at > ${TOLD('n.profile_id', 'through_at')})
      and n.kind in ('connection_request', 'reply', 'answer', 'mention', 'film_feedback', 'reaction')
      and (n.kind <> 'connection_request' or ?5 = 1)
      and ${PEOPLE}
      and (n.post_id is null or (${POST_OPEN}))
      and (n.comment_id is null or (c.id is not null and c.hidden_at is null and c.trashed_at is null))
      and s.email_notices <> 'off'
      and case n.kind
        when 'connection_request' then exists (select 1 from connections k where k.requester_id = n.actor_id and k.addressee_id = m.id and k.status = 'pending')
        when 'mention' then s.notify_mentions = 1
        when 'film_feedback' then s.notify_comments = 1 and exists (select 1 from films fi where fi.owner_id = m.id and fi.id = substr(n.link, -length(fi.id))
          and (exists (select 1 from film_feedback f where f.film_id = fi.id and f.author_id = n.actor_id and f.hidden_at is null)
            or exists (select 1 from insight_notes i where i.film_id = fi.id and i.viewer_id = n.actor_id and i.hidden_at is null)))
        when 'reaction' then s.email_notices = 'all' and exists (select 1 from reactions r where r.post_id = n.post_id and r.profile_id = n.actor_id)
        else s.notify_comments = 1 end
    order by n.id limit 2000`).bind(since, upTo, member, except, connections ? 1 : 0, until).all()).results;
  const written = !messages ? [] : (await env.DB.prepare(`select cm.profile_id, m.display_name as member_name, 'message' as kind, d.sender_id as actor_id, a.display_name as actor,
      null as post_id, '/messages/' || c.id as link, min(d.created_at) as created_at, null as own_text,
      exists (select 1 from direct_messages o where o.conversation_id = c.id and o.sender_id = d.sender_id and o.hidden_at is null
        and o.created_at > coalesce(cm.last_read_at, '') and o.created_at > coalesce(cm.cleared_at, '')
        and o.created_at > ?1 and o.created_at <= ${TOLD('cm.profile_id', 'through_at')}) as again
    from conversations c
      join conversation_members cm on cm.conversation_id = c.id
      join direct_messages d on d.conversation_id = c.id and d.created_at > ?1 and d.created_at <= ?2 and d.sender_id <> cm.profile_id and d.hidden_at is null
      join profiles m on m.id = cm.profile_id
      join account_settings s on s.profile_id = m.id
      join profiles a on a.id = d.sender_id
    where c.last_message_at > ?1 and cm.hidden_at is null and (?3 is null or cm.profile_id = ?3)
      and d.created_at > coalesce(cm.last_read_at, '') and d.created_at > coalesce(cm.cleared_at, '')
      and d.created_at > ${TOLD('cm.profile_id', 'through_at')}
      and d.created_at > coalesce((select max(x.read_at) from notifications x where x.profile_id = cm.profile_id and x.kind = 'message' and x.link = '/messages/' || c.id), '')
      and not exists (select 1 from direct_message_hides h where h.message_id = d.id and h.profile_id = cm.profile_id)
      and ${PEOPLE}
      and s.email_notices <> 'off' and s.notify_messages = 1
    group by c.id, cm.profile_id, d.sender_id order by created_at limit 2000`).bind(since, until, member, except).all()).results;
  // Likes on a comment make no notification, so there is nothing to mark as read: a like the member could have seen since
  // (they were on the site after it) is left out.
  const likes = !commentLikes ? [] : (await env.DB.prepare(`select c.author_id as profile_id, m.display_name as member_name, 'comment_like' as kind, r.profile_id as actor_id,
      a.display_name as actor, c.post_id, c.id as comment_id, null as link, min(r.created_at) as created_at, c.body as own_text
    from comment_reactions r
      join comments c on c.id = r.comment_id
      join profiles m on m.id = c.author_id
      join account_settings s on s.profile_id = m.id
      join profiles a on a.id = r.profile_id
      left join posts po on po.id = c.post_id
    where r.created_at > ?1 and r.created_at <= ?2 and (?3 is null or m.id = ?3) and m.id <> a.id
      and r.created_at > ${TOLD('m.id', 'through_at')}
      and r.created_at > coalesce((select max(x.read_at) from notifications x where x.profile_id = m.id), '')
      and r.created_at > coalesce((select max(cm.last_read_at) from conversation_members cm where cm.profile_id = m.id), '')
      and c.hidden_at is null and c.trashed_at is null and ${PEOPLE} and ${POST_OPEN}
      and s.email_notices = 'all'
    group by c.id, r.profile_id order by created_at limit 1000`).bind(since, until, member, except).all()).results;
  return [...written, ...notices, ...likes].map((r) => ({ ...r, again: r.again === 1, path: pathOf(r), target: r.comment_id ?? r.post_id ?? r.link ?? r.actor_id }));
}

/** Where the button goes: the notification's own page, else the post, else the list. Only a plain path on this site. */
function pathOf(r) {
  const path = r.link || (r.post_id ? `/posts/${r.post_id}` : '/notifications');
  return /^\/[A-Za-z0-9/_?=&-]{0,199}$/.test(path) && !path.startsWith('//') ? path : '/notifications';
}

/** Nothing from before the switch was turned on, and nothing older than three days. */
async function sinceOf(env, at) {
  const row = await env.DB.prepare("select updated_at from community_modules where id = 'member_notice_emails'").first();
  const floor = before(at, WINDOW_MS);
  return row?.updated_at && row.updated_at > floor ? row.updated_at : floor;
}
const newestNotice = async (env) => (await env.DB.prepare('select max(id) as id from notifications').first())?.id ?? 0;

// The job ---------------------------------------------------------------------------------------------------------------------

/** Whether this member is due an email now. rows: their unseen news. sentAt: their emails of the last 24 hours, newest first. */
export function isDue(rows, { at, sentAt = [], here = false }) {
  if (!rows.length || sentAt.length >= DAY_MAX) return false;
  const last = sentAt[0] ?? null;
  if (last && last > before(at, GAP_MS)) return false;
  const settled = (list, ms) => list.filter((r) => r.created_at <= before(at, ms)).map((r) => r.created_at).sort()[0] ?? null;
  const canWait = (r) => LIKES.has(r.kind) || r.again === true;
  const oldest = settled(rows.filter((r) => !canWait(r)), WAIT_MS)
    ?? (last && last > before(at, LIKES_GAP_MS) ? null : settled(rows, LIKES_WAIT_MS));
  if (!oldest) return false;
  return !here || oldest <= before(at, HELD_MS);
}

/** notice-emails: queues at most one email for each member who is due one. Answers { status, body }, counts only. */
export async function runNoticeEmails(env, at = new Date(), { room = Infinity } = {}) {
  if (!(await memberNoticeEmailsOn(env))) return { status: 200, body: { skipped: 'Member notice emails are switched off.' } };
  await env.DB.batch([
    env.DB.prepare('delete from member_notice_emails where created_at < ?1').bind(before(at, KEEP_LOG_MS)),
    env.DB.prepare('delete from member_notice_unsubscribes where created_at < ?1').bind(before(at, KEEP_TOKENS_MS)),
  ]);
  if (room <= ROOM_KEPT) return { status: 200, body: { queued: 0, waiting: 'Today’s remaining emails are kept for sign-in codes.' } };
  const upTo = await newestNotice(env);
  const by = Map.groupBy(await unseen(env, { since: await sinceOf(env, at), upTo, at }), (r) => r.profile_id);
  if (!by.size) return { status: 200, body: { queued: 0 } };
  const sent = Map.groupBy((await env.DB.prepare('select profile_id, created_at from member_notice_emails where created_at > ?1 order by created_at desc')
    .bind(before(at, 24 * HOUR)).all()).results, (r) => r.profile_id);
  const waiting = new Set((await env.DB.prepare("select profile_id from email_outbox where template = ?1 and status = 'queued'").bind(NOTICE_TEMPLATE).all()).results.map((r) => r.profile_id));
  // Presence not answering counts as nobody here: unseen for 15 minutes is still away.
  const here = await openPages(env);
  const now = at.toISOString();
  const due = [...by].filter(([id, rows]) => !waiting.has(id) && isDue(rows, { at, sentAt: (sent.get(id) ?? []).map((r) => r.created_at), here: here.has(id) }))
    .slice(0, Math.min(RUN_MAX, room - ROOM_KEPT));
  let queued = 0;
  for (const [profileId] of due) {
    const id = crypto.randomUUID();
    // The gap is checked again inside the insert, so two runs at once queue one email.
    const res = await env.DB.batch([
      env.DB.prepare(`insert into member_notice_emails (id, profile_id, through_id, through_at, created_at)
        select ?1, ?2, ?3, ?6, ?4 where not exists (select 1 from member_notice_emails where profile_id = ?2 and created_at > ?5)`).bind(id, profileId, upTo, now, before(at, GAP_MS), before(at, SETTLE_MS)),
      env.DB.prepare(`insert into email_outbox (template, profile_id, data, created_at)
        select ?1, ?2, ?3, ?4 where exists (select 1 from member_notice_emails where id = ?5)`).bind(NOTICE_TEMPLATE, profileId, JSON.stringify({ notice: id }), now, id),
    ]);
    queued += res[1].meta.changes ? 1 : 0;
  }
  if (queued) console.log(`notice-emails ${JSON.stringify({ queued })}`);
  return { status: 200, body: { queued } };
}

// The email -------------------------------------------------------------------------------------------------------------------

/**
 * Text somebody else wrote, made unable to become a link: no formatting or hidden marks, no web address, and no "name.com"
 * a mail app would turn into one ("Dr.Smith" reads "Dr. Smith"). The marks come out until none is left, because taking one
 * out of "ht*tps://" makes an address; after the addresses are broken up nothing more is taken out.
 */
function unlinked(text, max) {
  let t = String(text ?? '').normalize('NFKC').replace(/\p{Cc}+/gu, ' ').replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}<>]+/gu, '').slice(0, 1000);
  for (let was = null; was !== t;) { was = t; t = cleanTitle(t, 1000); }
  t = t.replace(/\S*(?::\/\/|www\.)\S*/gi, ' ').replace(/\/{2,}|[\\@]+/g, ' ').replace(/[.\u3002]+(?=\p{M}*\p{L}[\p{L}\p{M}])/gu, '. ').replace(/\s+/g, ' ').trim();
  const chars = [...t];
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : t;
}
/** A display name fit for a subject line, at most 60 characters. */
const nameOf = (name) => unlinked(name, 60);
/** A few of the member's own words. */
const excerptOf = (text) => cleanTitle(cleanTitle(String(text ?? ''), 400).replace(/\bhttps?:\/\/\S+/gi, '…'), 90);

/** The news as the email tells it: people grouped by what they did and to what, most pressing first. */
export function groupNotices(rows) {
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.kind} ${r.kind === 'connection_request' || r.kind === 'message' ? r.actor_id : r.target}`;
    const g = groups.get(key) ?? { kind: r.kind, people: new Map(), path: r.path, excerpt: excerptOf(r.own_text) };
    g.people.set(r.actor_id, nameOf(r.actor));
    groups.set(key, g);
  }
  return {
    people: new Map(rows.map((r) => [r.actor_id, nameOf(r.actor)])).size,
    groups: [...groups.values()].map((g) => ({ ...g, people: [...g.people.entries()].map(([id, name]) => ({ id, name })) }))
      .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind)),
  };
}

/**
 * What goes in the email, made in the minute it is sent. Null cancels it: the switch or the member's choice changed, or they
 * have seen everything since. Then its log row goes too, so the next news doesn't wait four hours for an email never sent.
 */
export async function prepareNoticeEmail(env, row, data, { site, api = null, at = new Date() }) {
  const id = typeof data.notice === 'string' ? data.notice : '';
  const log = await env.DB.prepare('select id from member_notice_emails where id = ?1 and profile_id = ?2').bind(id, row.profile_id).first();
  if (!log) return null;
  const drop = async () => { await env.DB.prepare('delete from member_notice_emails where id = ?1').bind(id).run(); return null; };
  if (!(await memberNoticeEmailsOn(env))) return drop();
  const upTo = await newestNotice(env);
  const rows = await unseen(env, { since: await sinceOf(env, at), upTo, at, member: row.profile_id, except: id });
  if (!rows.length) return drop();
  // They opened the site while it waited: the same rule as when it was queued. The news stays news, for when they leave.
  if ((await openPages(env)).has(row.profile_id)) {
    const sentAt = (await env.DB.prepare('select created_at from member_notice_emails where profile_id = ?1 and id <> ?2 and created_at > ?3 order by created_at desc')
      .bind(row.profile_id, id, before(at, 24 * HOUR)).all()).results.map((r) => r.created_at);
    if (!isDue(rows, { at, sentAt, here: true })) return drop();
  }
  const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
  await env.DB.batch([
    // What came in while it waited rides along, so it counts as told; and the hours to the next one start now.
    env.DB.prepare('update member_notice_emails set through_id = ?2, through_at = ?3, created_at = ?4 where id = ?1').bind(id, upTo, before(at, SETTLE_MS), at.toISOString()),
    env.DB.prepare('insert into member_notice_unsubscribes (token_hash, profile_id, created_at) values (?1, ?2, ?3)').bind(await sha256Hex(token), row.profile_id, at.toISOString()),
  ]);
  return { ...data, firstName: nameOf(String(rows[0].member_name ?? '').trim().split(/\s+/)[0]), ...groupNotices(rows),
    unsubscribeUrl: `${site}/unsubscribe/notices?token=${token}`, oneClickUrl: api ? `${api}/notices/one-click?token=${token}` : null };
}

/** An email that could not be made told nothing: its news is news again in four hours. data: its outbox row's. Never throws. */
export async function dropNoticeEmail(env, data) {
  try { await env.DB.prepare("update member_notice_emails set through_id = 0, through_at = '', created_at = ?2 where id = ?1").bind(String(data?.notice ?? ''), nowIso()).run(); }
  catch (e) { console.error('member notice email not dropped', e?.message); }
}

/** The email itself, from prepareNoticeEmail's data: { subject, html, text, headers }. */
export function renderNoticeEmail(data, { siteUrl, v2 = false, signature = null, area = {} }) {
  const w = noticeWords(data.lang);
  const lang = noticeWords(data.lang) === noticeWords('en') ? 'en' : data.lang;
  const site = trimSlash(siteUrl);
  const groups = data.groups ?? [];
  const named = (people) => people.map((p) => p.name || w.someone);
  const line = (g) => w.line[g.kind](w.names(named(g.people)), g.people.length > 1);
  const quote = (g) => (g.excerpt ? (g.kind === 'comment_like' ? w.yourComment(g.excerpt) : LIKES.has(g.kind) || g.kind === 'reply' || g.kind === 'answer' ? w.yourPost(g.excerpt) : null) : null);
  let subject; let heading; let blocks; let preheader;
  if (groups.length === 1) {
    const g = groups[0];
    subject = line(g);
    heading = w.heading[g.kind];
    preheader = w.body[g.kind];
    blocks = [{ p: w.hi(data.firstName) }, { p: `${line(g)}${fullStop(lang)}` }, ...(quote(g) ? [{ small: quote(g) }] : []), { p: w.body[g.kind] },
      { button: { href: `${site}${g.path}`, label: w.button[g.kind] } }];
  } else {
    const everyone = [...new Map(groups.flatMap((g) => g.people).map((p) => [p.id, p])).values()];
    const who = w.names(named(everyone));
    const onlyLikes = groups.every((g) => LIKES.has(g.kind));
    const shown = groups.length > 6 ? groups.slice(0, 5) : groups;
    subject = (onlyLikes ? w.likedYours : w.reachedOut)(who, everyone.length > 1);
    heading = onlyLikes ? w.heading.likes : w.heading.several;
    preheader = line(groups[0]);
    blocks = [{ p: w.hi(data.firstName) }, { p: w.body.several },
      { bullets: [...shown.map(line), ...(groups.length > shown.length ? [w.more(groups.length - shown.length)] : [])] },
      { button: { href: `${site}/notifications`, label: w.button.several } }];
  }
  blocks.push({ p: w.glad });
  const settingsUrl = `${site}/settings#notifications`;
  const headers = data.unsubscribeUrl ? (data.oneClickUrl
    ? { 'List-Unsubscribe': `<${data.oneClickUrl}>, <${data.unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
    : { 'List-Unsubscribe': `<${data.unsubscribeUrl}>` }) : null;
  if (v2) {
    return { ...brandedEmail({ lang, siteUrl: site, subject, heading, kicker: w.kicker, preheader, blocks, signature: signature ?? DEFAULT_SIGNATURE,
      footer: { note: w.footer, unsubscribeUrl: data.unsubscribeUrl, settingsUrl }, area }), headers };
  }
  return { ...plainEmail(blocks, { lang, subject, note: w.footer, area, links: [{ href: settingsUrl, label: w.settings }, { href: data.unsubscribeUrl, label: w.unsubscribe }] }), headers };
}

/** The look before the branded layout (email_template_v2 off), as the site's other emails have it. */
function plainEmail(blocks, { lang, subject, note, area, links }) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const end = signatureAreaBlock({ ...area, lang, reason: note, links: links.filter((l) => l.href) });
  const html = blocks.map((b) => (b.bullets ? `<ul style="margin:0 0 16px">${b.bullets.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`
    : b.button ? `<p style="margin:0 0 16px"><a href="${esc(b.button.href)}">${esc(b.button.label)}</a></p>` : `<p style="margin:0 0 16px">${esc(b.p ?? b.small)}</p>`)).join('\n');
  const text = blocks.map((b) => (b.bullets ? b.bullets.map((t) => `• ${t}`).join('\n') : b.button ? `${b.button.label}: ${b.button.href}` : b.p ?? b.small)).join('\n\n');
  const tag = ORIGINAL_LANGS.includes(lang) ? '' : ` lang="${htmlLang(lang)}"${dirAttr(lang)}`;
  const page = `<div${tag} style="font-family:Georgia,serif;font-size:16px;line-height:1.5;color:#1a1a1a;max-width:560px">\n${html}\n</div>\n${end.html}`;
  return { subject, html: forScript(page, lang, [end.html]), text: `${text}\n\n${end.text}` };
}

// Stopping them -----------------------------------------------------------------------------------------------------------------

/** Turns these emails off for the token's member and cancels any still waiting. False when the token isn't known. */
async function stopFor(env, token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return false;
  let who = null;
  try { who = (await env.DB.prepare('select profile_id from member_notice_unsubscribes where token_hash = ?1').bind(await sha256Hex(token)).first())?.profile_id; }
  catch (e) { if (!/no such table/i.test(String(e?.message))) throw e; } // before migration 0079 no link was ever sent
  if (!who) return false;
  await env.DB.batch([
    env.DB.prepare("update account_settings set email_notices = 'off', updated_at = ?2 where profile_id = ?1").bind(who, nowIso()),
    env.DB.prepare("update email_outbox set status = 'cancelled' where profile_id = ?1 and status = 'queued' and template = ?2").bind(who, NOTICE_TEMPLATE),
  ]);
  return true;
}
const plain = (text, status) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

/** The address in List-Unsubscribe: a mail app's POST acts; a visit (link scanners too) goes to the page, which asks first. */
const oneClick = (siteUrl) => async ({ env, request, url }) => {
  const token = url.searchParams.get('token') ?? '';
  if (request.method === 'GET') return new Response(null, { status: 303, headers: { Location: `${siteUrl(env)}/unsubscribe/notices?token=${encodeURIComponent(token)}`, 'Cache-Control': 'no-store' } });
  return (await stopFor(env, token)) ? plain('You won’t get these emails any more. You can turn them back on in Settings.', 200) : plain('That link didn’t work.', 400);
};

/** siteUrl comes from senders.js, which mounts these. No switch on them: a link in an email already sent must keep working. */
export const noticeEmailRoutes = (siteUrl) => [
  { method: 'POST', path: '/notices/unsubscribe', module: 'senders', allow: anyone, handler: async ({ env, request }) => json(await stopFor(env, (await readJson(request)).token)) },
  { method: 'GET', path: '/notices/one-click', module: 'senders', allow: anyone, handler: oneClick(siteUrl) },
  { method: 'POST', path: '/notices/one-click', module: 'senders', allow: anyone, handler: oneClick(siteUrl) },
];
