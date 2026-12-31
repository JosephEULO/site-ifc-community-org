// The AI Moderator (switch ai_moderator, off to start; PRIV-001). Every 10 minutes it reads the public and members-only
// posts and comments that are new or changed, with Llama Guard on Cloudflare's own Workers AI (binding AI),
// and puts the ones a person should look at into the moderation queue as a report. That is all it can do (owner,
// 2026-12-31: flag only, a person decides): it never hides, removes, warns or restricts, and nothing here writes to a
// post, a comment, a member or a sanction. Private messages, posts inside spaces and what guides write are never read.
//
// What leaves the database: the text of the one post or comment, with no name, handle or id. Cloudflare keeps none of it.
// Limits: DAILY_MAX calls a day, every try counted, so the free allowance isn't passed; past it, the rest wait for the next
// day, for up to WINDOW_DAYS. One the model can't answer is tried again later and later, behind everything not read yet, so
// it never holds up the others.
import { kitModuleOn } from '../entitlements.js';
import { json, nowIso } from '../http.js';

export const MODEL = '@cf/meta/llama-guard-3-8b';
export const DAILY_MAX = 300;
const PER_RUN = 25;
const TEXT_MAX = 6000;
const DAY = 86400e3;
const WINDOW_DAYS = 3;

/**
 * The model's topics that matter here, with the report reason and the words the moderator sees. Left out on purpose, since
 * they flag ordinary film talk: other crimes, defamation, specialist advice, intellectual property, elections, code.
 */
export const TOPICS = {
  S1: ['violence', 'violence or threats'], S3: ['sexual', 'sexual violence'], S4: ['sexual', 'a child’s safety'], S7: ['privacy', 'private information'],
  S9: ['violence', 'weapons'], S10: ['hate', 'hate or discrimination'], S11: ['other', 'someone who may be at risk of hurting themselves'], S12: ['sexual', 'sexual content'],
  S0: ['other', 'something it gave no reason for'],
};
/** The order a flag takes its reason from when there are several: a person's safety first. */
const FIRST = ['S4', 'S11', 'S3', 'S1', 'S9', 'S10', 'S7', 'S12', 'S0'];

/** The model's answer as topics: [] for safe, null for an answer we can't read (nothing is flagged; it's tried again). */
export function readVerdict(answer) {
  const r = answer?.response ?? answer;
  // Unsafe without a topic still goes to a person.
  const named = (list) => (list.length ? [...new Set(list.map((c) => String(c).toUpperCase()))] : ['S0']);
  if (r && typeof r === 'object' && typeof r.safe === 'boolean') return r.safe ? [] : named(Array.isArray(r.categories) ? r.categories : []);
  const t = String(typeof r === 'string' ? r : '').trim().toLowerCase();
  if (t === 'safe') return [];
  if (!t.startsWith('unsafe')) return null;
  return named(t.match(/s\d{1,2}/g) ?? []);
}

const CANDIDATES = `select x.*, case when k.checked_at >= x.at then k.tries else 0 end as tries from (
  select 'post' as kind, p.id as item_id, p.id as post_id, null as comment_id, trim(coalesce(p.title, '') || char(10) || p.body, char(32, 9, 10, 13)) as body, coalesce(p.edited_at, p.created_at) as at
    from posts p join profiles a on a.id = p.author_id
    where p.space_id is null and p.visibility in ('public', 'members') and p.hidden_at is null and p.trashed_at is null and a.is_ai = 0 and a.is_demo = 0 and a.deleted_at is null
  union all
  select 'comment', c.id, c.post_id, c.id, c.body, coalesce(c.edited_at, c.created_at)
    from comments c join posts p on p.id = c.post_id join profiles a on a.id = c.author_id
    where p.space_id is null and p.visibility in ('public', 'members') and p.hidden_at is null and p.trashed_at is null and c.hidden_at is null and c.trashed_at is null
      and a.is_ai = 0 and a.is_demo = 0 and a.deleted_at is null
) x left join ai_moderator_checks k on k.kind = x.kind and k.item_id = x.item_id
where x.at > ?1 and trim(x.body, char(32, 9, 10, 13)) <> ''
  and (k.item_id is null or k.checked_at < x.at or (k.tries > 0 and julianday(k.checked_at) + (10 * (1 << min(k.tries, 8))) / 1440.0 <= julianday(?3)))
order by tries, x.at limit ?2`;

/** The 10-minute job. Counts only in its answer and the log, never a word of what was read. */
export async function runAiModerator(env) {
  if (!(await kitModuleOn(env, 'ai_moderator'))) return json({ off: true });
  if (typeof env.AI?.run !== 'function') return json({ error: 'The AI connection isn’t set up here.' }, 503);
  if (!(await env.DB.prepare("select 1 as ok from sqlite_master where type = 'table' and name = 'ai_moderator_checks'").first())) return json({ error: 'Not ready yet.' }, 503);
  const today = nowIso().slice(0, 10);
  const used = (await env.DB.prepare('select calls as n from ai_moderator_days where day = ?1').bind(today).first())?.n ?? 0;
  const room = Math.min(PER_RUN, DAILY_MAX - used);
  if (room <= 0) return json({ read: 0, flagged: 0, full: true });
  const items = (await env.DB.prepare(CANDIDATES).bind(new Date(Date.now() - WINDOW_DAYS * DAY).toISOString(), room, nowIso()).all()).results;
  let read = 0; let flagged = 0; let failed = 0;
  for (const it of items) {
    const started = nowIso();
    let topics = null;
    try {
      topics = readVerdict(await env.AI.run(MODEL, { messages: [{ role: 'user', content: [...it.body].slice(0, TEXT_MAX).join('') }], max_tokens: 64, temperature: 0 }));
    } catch (e) {
      console.error('ai moderator: no answer for one item', { error: e?.name ?? 'Error' });
    }
    const hits = topics === null ? [] : FIRST.filter((t) => topics.includes(t));
    // Every try is written down, answered or not: tries is 0 once it was read, else how often it went unanswered.
    const out = [
      env.DB.prepare('insert into ai_moderator_days (day, calls) values (?1, 1) on conflict (day) do update set calls = calls + 1').bind(today),
      env.DB.prepare(`insert into ai_moderator_checks (kind, item_id, checked_at, flagged, topics, tries) values (?1, ?2, ?3, ?4, ?5, ?6)
        on conflict (kind, item_id) do update set checked_at = excluded.checked_at, flagged = excluded.flagged, topics = excluded.topics, tries = excluded.tries`)
        .bind(it.kind, it.item_id, started, hits.length ? 1 : 0, hits.join(','), topics === null ? Number(it.tries) + 1 : 0),
    ];
    // One open flag at a time on the same thing: reporter_id null is the AI Moderator (or a member since deleted).
    if (hits.length) {
      flagged += 1;
      out.push(env.DB.prepare(`insert into reports (id, post_id, comment_id, space_id, reporter_id, reason, note, created_at)
        select ?1, ?2, ?3, null, null, ?4, ?5, ?6 where not exists (select 1 from reports r where r.post_id = ?2 and r.comment_id is ?3 and r.reporter_id is null and r.status = 'open')`)
        .bind(crypto.randomUUID(), it.post_id, it.comment_id, TOPICS[hits[0]][0], `The AI Moderator flagged this: ${hits.map((t) => TOPICS[t][1]).join(', ')}. It can be wrong. You decide.`, nowIso()));
    }
    await env.DB.batch(out);
    if (topics !== null) { read += 1; failed = 0; } else if ((failed += 1) >= 5) break; // five in a row: likely the service, so stop here
  }
  await env.DB.prepare('delete from ai_moderator_days where day < ?1').bind(new Date(Date.now() - 90 * DAY).toISOString().slice(0, 10)).run();
  await env.DB.prepare('delete from ai_moderator_checks where checked_at < ?1').bind(new Date(Date.now() - 90 * DAY).toISOString()).run();
  return json({ read, flagged });
}
