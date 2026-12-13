// Chapter vs chapter challenges (switch chapter_challenges_vs, off to start; migration 0041; owner, Dec 13, 2026).
//
// The Super Admin marks a challenge inter-chapter. While the switch is on, each new entry to such a challenge counts
// toward the entrant's most local joined chapter: the one whose areas fit their place best, else the one they joined
// first. That chapter is written ONCE, when the entry is first made, and never moves: joining, leaving or moving later
// changes nothing. The leaderboard shows chapter names and counts only; an entrant's name shows only when they chose so
// (show_on_board). The chapter's Challenge Producer (or the Super Admin) can take an entry out of the chapter's count, or
// count it again.
import { anyone, member, superAdmin } from '../policies.js';
import { json, readJson } from '../http.js';
import { auditStatement } from '../audit.js';
import { Problems } from '../rules/profile.js';
import { viewerOf } from '../posts.js';
import { gateOpen } from '../modules.js';
import { bestChapterFor, loadChapter, placeToUse } from './chapters.js';
import { isProducer } from './chapterLocal.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message, e.status ?? 400); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const forbid = (message) => { const e = new Problems([message]); e.status = 403; throw e; };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

export async function chapterChallengesOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'chapter_challenges_vs'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'chapter_challenges_vs'));
}
const off = () => json({ error: 'module_off', errors: ['Chapter vs chapter challenges are switched off right now.'] }, 404);

/** The member's most local joined chapter (not archived), or null. */
export async function entrantChapter(env, profileId) {
  const [{ results: joined }, { results: areas }] = await Promise.all([
    env.DB.prepare(`select c.id, c.archived_at, m.joined_at from chapter_members m join chapters c on c.id = m.chapter_id
      where m.profile_id = ?1 and c.archived_at is null order by m.joined_at, c.position`).bind(profileId).all(),
    env.DB.prepare('select a.chapter_id, a.country_code, a.region, a.city from chapter_areas a join chapter_members m on m.chapter_id = a.chapter_id where m.profile_id = ?1').bind(profileId).all(),
  ]);
  if (!joined.length) return null;
  const place = await placeToUse(env, profileId);
  const best = place ? bestChapterFor(place, joined.map((c) => ({ ...c, areas: areas.filter((a) => a.chapter_id === c.id) }))) : null;
  return best?.chapter.id ?? joined[0].id;
}

/**
 * Called by challenges.js after an entry is saved: on an inter-chapter challenge while the switch is on, the entry's
 * chapter (only if it has none yet: frozen at first entry) and the entrant's board choice. Null when there's nothing to do.
 */
export async function entryChapterStatement(env, v, c, entryId, showOnBoard) {
  if (c.inter_chapter !== 1 || !(await chapterChallengesOn(env))) return null;
  const chapterId = await entrantChapter(env, v.id);
  // showOnBoard null (not sent): the entrant's earlier choice stays.
  return env.DB.prepare('update challenge_entries set chapter_id = coalesce(chapter_id, ?2), show_on_board = coalesce(?3, show_on_board) where id = ?1')
    .bind(entryId, chapterId, showOnBoard === null ? null : showOnBoard ? 1 : 0);
}

const loadChallenge = (env, id) => (isId(id) ? env.DB.prepare('select * from challenges where id = ?1').bind(id).first() : null);

/** POST /challenges/:id/inter-chapter { on }: the Super Admin's flag. */
async function setInterChapter({ env, actor, params, request }) {
  if (!(await chapterChallengesOn(env))) return off();
  return run(async () => {
    const { on } = await readJson(request);
    if (typeof on !== 'boolean') refuse('On or off.');
    const c = await loadChallenge(env, params.id);
    if (!c) refuse('That challenge isn’t here.');
    await env.DB.batch([
      env.DB.prepare('update challenges set inter_chapter = ?2 where id = ?1').bind(c.id, on ? 1 : 0),
      auditStatement(env, actor.id, 'site', `${on ? 'Made' : 'Unmade'} ${c.title} a chapter vs chapter challenge`, { kind: 'challenge', target: c.id }),
    ]);
    return json(true);
  });
}

/**
 * GET /challenges/:id/chapter-board: one row per chapter with its counted entries. Chapter name and count only; the names
 * of entrants who chose to show theirs. Hidden entries and ones the Challenge Producer took out don't count.
 */
async function board({ env, actor, params }) {
  if (!(await chapterChallengesOn(env))) return off();
  const v = await viewerOf(env, actor);
  const c = await loadChallenge(env, params.id);
  const challengesOn = (await env.DB.prepare("select enabled from community_modules where id = 'challenges'").first())?.enabled === 1;
  if (!c || c.inter_chapter !== 1 || !(v.superAdmin || (challengesOn && c.published === 1)) || (c.is_demo === 1 && !v.demo)) return json([]);
  const { results } = await env.DB.prepare(`select e.chapter_id, ch.name, ch.slug, count(*) as entries,
      json_group_array(case when e.show_on_board = 1 then p.display_name end) as shown
    from challenge_entries e join chapters ch on ch.id = e.chapter_id join profiles p on p.id = e.entrant_id
    where e.challenge_id = ?1 and e.hidden = 0 and e.chapter_counted = 1 and ch.archived_at is null
    group by e.chapter_id order by entries desc, ch.name`).bind(c.id).all();
  return json(results.map((r) => ({
    chapter_id: r.chapter_id, chapter_name: r.name, chapter_slug: r.slug, entries: r.entries,
    shown_names: JSON.parse(r.shown).filter(Boolean).sort(),
  })));
}

const mayManage = async (env, v, chapterId) => v.superAdmin || (v.signedIn && !v.gone && (await isProducer(env, chapterId, v.id, ['challenge'])));

/** GET /chapters/:id/challenge-entries: the chapter's entries to inter-chapter challenges, for its Challenge Producer. */
async function chapterEntries({ env, actor, params }) {
  if (!(await chapterChallengesOn(env))) return off();
  return run(async () => {
    const v = await viewerOf(env, actor);
    const ch = await loadChapter(env, params.id);
    if (!(await mayManage(env, v, ch.id))) forbid('Only the chapter’s Challenge Producer and the Super Admin can see this.');
    const { results } = await env.DB.prepare(`select e.id, e.title, e.challenge_id, e.chapter_counted, e.hidden, c.title as challenge_title, p.display_name
      from challenge_entries e join challenges c on c.id = e.challenge_id join profiles p on p.id = e.entrant_id
      where e.chapter_id = ?1 and c.inter_chapter = 1 order by c.deadline_at desc, e.created_at`).bind(ch.id).all();
    return json(results.map((e) => ({ id: e.id, title: e.title, challenge_id: e.challenge_id, challenge_title: e.challenge_title,
      entrant_name: e.display_name, counted: e.chapter_counted === 1, hidden: e.hidden === 1 })));
  });
}

/** POST /challenges/entries/:id/chapter-count { counted }: the entry's chapter's Challenge Producer, or the Super Admin. */
async function setCounted({ env, actor, params, request }) {
  if (!(await chapterChallengesOn(env))) return off();
  return run(async () => {
    const v = await viewerOf(env, actor);
    const { counted } = await readJson(request);
    if (typeof counted !== 'boolean') refuse('Count it or take it out.');
    const e = isId(params.id) ? await env.DB.prepare('select e.*, c.title as challenge_title from challenge_entries e join challenges c on c.id = e.challenge_id where e.id = ?1').bind(params.id).first() : null;
    if (!e || !e.chapter_id) refuse('That entry doesn’t count toward a chapter.');
    if (!(await mayManage(env, v, e.chapter_id))) forbid('Only the chapter’s Challenge Producer and the Super Admin can do that.');
    const ch = await loadChapter(env, e.chapter_id);
    await env.DB.batch([
      env.DB.prepare('update challenge_entries set chapter_counted = ?2 where id = ?1').bind(e.id, counted ? 1 : 0),
      auditStatement(env, v.id, 'site', `${counted ? 'Counted' : 'Took out'} an entry ${counted ? 'in' : 'of'} the ${ch.name} chapter’s count for ${e.challenge_title}`, { kind: 'chapter', target: ch.id }),
    ]);
    return json(true);
  });
}

/** POST /challenges/entries/:id/board { show }: the entrant decides whether their name shows on the chapter leaderboard. */
async function setShown({ env, actor, params, request }) {
  if (!(await chapterChallengesOn(env))) return off();
  return run(async () => {
    const { show } = await readJson(request);
    if (typeof show !== 'boolean') refuse('Show or hide.');
    const e = isId(params.id) ? await env.DB.prepare('select id, entrant_id from challenge_entries where id = ?1').bind(params.id).first() : null;
    if (!e || e.entrant_id !== actor.id) refuse('That isn’t your entry.');
    await env.DB.prepare('update challenge_entries set show_on_board = ?2 where id = ?1').bind(e.id, show ? 1 : 0).run();
    return json(true);
  });
}

export const chapterChallengeRoutes = [
  { method: 'POST', path: '/challenges/:id/inter-chapter', module: 'challenges', allow: superAdmin, handler: setInterChapter },
  { method: 'GET', path: '/challenges/:id/chapter-board', module: 'challenges', allow: anyone, handler: board },
  { method: 'GET', path: '/chapters/:id/challenge-entries', module: 'chapters', allow: member, handler: chapterEntries },
  { method: 'POST', path: '/challenges/entries/:id/chapter-count', module: 'challenges', allow: member, handler: setCounted },
  { method: 'POST', path: '/challenges/entries/:id/board', module: 'challenges', allow: member, handler: setShown },
];
