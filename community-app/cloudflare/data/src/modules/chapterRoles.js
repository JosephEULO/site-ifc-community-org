// Chapter leadership (migration 0037; owner, Dec 13, 2026). Four roles per chapter, with plain titles the Super Admin can
// rename (chapter_role_settings): Chapter Producer, Events Producer, Outreach Producer and Challenge Producer. The Chapter
// Producer IS the existing chapter coordinator role (chapter_coordinators): approving one makes them a coordinator, who
// moderates the chapter's Room, and stepping down takes that away. There is no second coordinator table.
//
//   switch chapter_roles             (off to start) the "Chapter leadership" panel, applications, terms, stepping down
//   switch chapter_leadership_calls  (off to start) "This chapter is looking for a Chapter Producer — step in?" at
//                                    15 active members (the other three roles at 30), with one notice per threshold, ever
//
// Only the Super Admin approves or declines (owner rule): the routes are superAdmin-only, so coordinators, Chapter
// Producers, Room moderators and other admin roles get 403. Every step is logged, the approver as the actor.
//
// "Active member": a member of the chapter whose session was used in the last 90 days (sessions roll forward 30 days when
// used, so expires_at later than 60 days ago), or who posted or commented in the last 90 days.
import { anyone, member, superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { Problems, btrim, chars } from '../rules/profile.js';
import { viewerOf, byIds } from '../posts.js';
import { gateOpen } from '../modules.js';
import { canSee, canTakePart, chaptersOn, giveSpaceStatements, isCoordinator, loadChapter, takeSpaceStatements } from './chapters.js';
import { advanceOpenings, attachApplication, chapterElectionsOn, decidedByElection, roleBeingDecided } from './chapterElections.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const DAY = 86400e3;

export const ROLES = Object.freeze(['chapter', 'events', 'outreach', 'challenge']);
/** The agreement members accept to apply (docs/chapters/leadership-agreement.md, the owner's draft to review). */
export const AGREEMENT_VERSION = '2026-12-13-draft.2';

/** Both switches start off: on only when their row says so, and while chapters is on. */
export async function chapterRolesOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'chapter_roles'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'chapter_roles'));
}
export async function leadershipCallsOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'chapter_leadership_calls'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'chapter_leadership_calls'));
}

export async function roleSettings(env) {
  return (await env.DB.prepare('select * from chapter_role_settings where id = 1').first()) ?? {
    title_chapter: 'Chapter Producer', title_events: 'Events Producer', title_outreach: 'Outreach Producer', title_challenge: 'Challenge Producer',
    call_producer_at: 15, call_others_at: 30, term_months: 6, per_role: 2, remind_days: 30,
    apply_days: 7, vote_days: 7, voter_min_age_days: 30, min_votes: 3,
  };
}
export const titleOf = (s, role) => s[`title_${role}`];

/** Members of the chapter active in the last 90 days (see the top of this file). */
export async function activeMembers(env, chapterId, at = new Date()) {
  const since = new Date(at.getTime() - 90 * DAY).toISOString();
  const sessionSince = new Date(at.getTime() - 60 * DAY).toISOString();
  const row = await env.DB.prepare(`select count(*) as n from chapter_members m join profiles p on p.id = m.profile_id
    where m.chapter_id = ?1 and p.deleted_at is null and p.trashed_at is null and p.is_ai = 0 and coalesce(p.is_demo, 0) = 0 and (
      exists (select 1 from sessions s where s.profile_id = p.id and s.expires_at > ?3)
      or exists (select 1 from posts x where x.author_id = p.id and x.created_at > ?2)
      or exists (select 1 from comments x where x.author_id = p.id and x.created_at > ?2))`).bind(chapterId, since, sessionSince).first();
  return row?.n ?? 0;
}

/** Who holds each role now: the Chapter Producer from chapter_coordinators (with its term when it has one), the others from chapter_roles. */
export async function holders(env, chapterId) {
  const [coords, terms] = await Promise.all([
    env.DB.prepare('select profile_id from chapter_coordinators where chapter_id = ?1 order by added_at').bind(chapterId).all(),
    env.DB.prepare('select profile_id, role, ends_at from chapter_roles where chapter_id = ?1 and ended_at is null').bind(chapterId).all(),
  ]);
  const out = Object.fromEntries(ROLES.map((r) => [r, []]));
  for (const k of coords.results) out.chapter.push({ profile_id: k.profile_id, ends_at: terms.results.find((t) => t.role === 'chapter' && t.profile_id === k.profile_id)?.ends_at ?? null });
  for (const t of terms.results) if (t.role !== 'chapter') out[t.role].push({ profile_id: t.profile_id, ends_at: t.ends_at });
  return out;
}

/**
 * Leadership calls: when the chapter reaches a threshold of active members, its members get one notice, once per
 * threshold, ever (chapter_role_calls). Called when someone joins and when the panel is read, and by the daily job.
 * Returns which tiers are reached now (for the panel).
 */
export async function checkLeadershipCalls(env, chapterId, at = new Date()) {
  if (!(await leadershipCallsOn(env)) || !(await chapterRolesOn(env))) return { producer: false, others: false, active: null };
  const [s, active] = await Promise.all([roleSettings(env), activeMembers(env, chapterId, at)]);
  const reached = { producer: active >= s.call_producer_at, others: active >= s.call_others_at };
  const c = await env.DB.prepare('select id, slug, name, archived_at, is_open from chapters where id = ?1').bind(chapterId).first();
  if (!c || c.archived_at || c.is_open !== 1) return { ...reached, active };
  const now = at.toISOString();
  for (const tier of ['producer', 'others']) {
    if (!reached[tier]) continue;
    // The insert decides, so two at once never both notify.
    const r = await env.DB.prepare('insert or ignore into chapter_role_calls (chapter_id, tier, notified_at) values (?1, ?2, ?3)').bind(chapterId, tier, now).run();
    if (!r.meta.changes) continue;
    await env.DB.prepare(`insert into notifications (profile_id, kind, detail, link, created_at)
      select m.profile_id, 'chapter_call', ?2, ?3, ?4 from chapter_members m join profiles p on p.id = m.profile_id
      where m.chapter_id = ?1 and p.deleted_at is null and p.is_ai = 0`).bind(chapterId, tier, `/chapters/${c.slug}`, now).run();
  }
  return { ...reached, active };
}

const visibleChapter = async (env, v, chapterId) => {
  const c = await loadChapter(env, chapterId);
  const coords = (await env.DB.prepare('select profile_id from chapter_coordinators where chapter_id = ?1').bind(c.id).all()).results.map((r) => r.profile_id);
  if (!canSee(v, c, await chaptersOn(env), coords)) refuse('That chapter isn’t here.');
  return c;
};
const offResponse = () => json({ error: 'module_off', errors: ['Chapter leadership is switched off right now.'] }, 404);

/**
 * GET /chapters/:id/leadership: the "Chapter leadership" panel. Each role with its title, holders (who and until when) and
 * free places; the open calls; and the reader's own applications and roles. Names come from the member cards the app
 * already has, by id.
 */
async function leadership({ env, actor, params }) {
  if (!(await chapterRolesOn(env))) return offResponse();
  return run(async () => {
    const v = await viewerOf(env, actor);
    const c = await visibleChapter(env, v, params.id);
    const [s, held, calls, elections] = await Promise.all([roleSettings(env), holders(env, c.id), checkLeadershipCalls(env, c.id), chapterElectionsOn(env)]);
    const mine = v.signedIn
      ? (await env.DB.prepare("select id, role, status, created_at from chapter_role_applications where chapter_id = ?1 and profile_id = ?2 and status = 'pending'").bind(c.id, v.id).all()).results
      : [];
    const joined = v.signedIn && Boolean(await env.DB.prepare('select 1 from chapter_members where chapter_id = ?1 and profile_id = ?2').bind(c.id, v.id).first());
    return json({
      roles: ROLES.map((role) => ({
        role, title: titleOf(s, role), holders: held[role], max: s.per_role,
        // A call shows while its threshold is reached and nobody holds the role yet.
        call: held[role].length === 0 && (role === 'chapter' ? calls.producer : calls.others),
      })),
      pending: mine,
      can_apply: joined && !v.gone && !v.isAi,
      agreement: AGREEMENT_VERSION,
      // Chapter elections (chapterElections.js): the panel shows the ballot and the candidates' agreement point.
      elections,
    });
  });
}

/** POST /chapters/:id/leadership/apply { role, why, availability, agreed }: a member of the chapter applies for a role. */
async function apply({ env, actor, params, request }) {
  if (!(await chapterRolesOn(env))) return offResponse();
  return run(async () => {
    const v = await viewerOf(env, actor);
    const c = await visibleChapter(env, v, params.id);
    if (c.archived_at || v.gone || v.isAi) refuse('That chapter isn’t here.');
    const d = await readJson(request);
    const role = String(d.role ?? '');
    const why = btrim(String(d.why ?? ''));
    const availability = btrim(String(d.availability ?? ''));
    const problems = [];
    if (!ROLES.includes(role)) problems.push('Pick a role.');
    if (chars(why) < 10 || chars(why) > 600) problems.push('Say why you (10 to 600 characters).');
    if (chars(availability) < 2 || chars(availability) > 200) problems.push('Say when you’re available (up to 200 characters).');
    if (d.agreed !== true) problems.push('Read and accept the Chapter Leadership Agreement.');
    if (problems.length) throw new Problems(problems);
    if (!(await env.DB.prepare('select 1 from chapter_members where chapter_id = ?1 and profile_id = ?2').bind(c.id, v.id).first())) refuse('Join the chapter first.');
    if (!(await canTakePart(env, c.id, v.id))) refuse('This chapter is for filmmakers in its area.');
    const held = await holders(env, c.id);
    if (held[role].some((h) => h.profile_id === v.id)) refuse('You already hold this role.');
    const s = await roleSettings(env);
    // Elections (chapter_elections): while a role is past applying (an offer, a vote, a decision), new applications wait.
    if (await roleBeingDecided(env, c.id, role)) refuse('This role is being decided right now. You can apply when it opens again.');
    if (await env.DB.prepare("select 1 from chapter_role_applications where chapter_id = ?1 and profile_id = ?2 and role = ?3 and status = 'pending'").bind(c.id, v.id, role).first()) {
      refuse('You’ve already applied. The Super Admin will answer.');
    }
    const id = crypto.randomUUID();
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare(`insert into chapter_role_applications (id, chapter_id, profile_id, role, why, availability, agreement, agreed_at, created_at)
        values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)`).bind(id, c.id, v.id, role, why, availability, AGREEMENT_VERSION, now),
      auditStatement(env, v.id, 'site', `Applied to be ${titleOf(s, role)} of the ${c.name} chapter`, { kind: 'chapter', target: c.id, detail: { application: id } }),
    ]);
    await attachApplication(env, c.id, role, id);
    return json(id);
  });
}

/** Ends one live role (stepping down, an expired term, or the coordinator removed), with the Room side for the Chapter Producer. */
async function endStatements(env, c, profileId, role, reason, at) {
  const out = [env.DB.prepare('update chapter_roles set ended_at = ?4, ended_reason = ?5 where chapter_id = ?1 and profile_id = ?2 and role = ?3 and ended_at is null')
    .bind(c.id, profileId, role, at, reason)];
  if (role === 'chapter') {
    const k = await env.DB.prepare('select * from chapter_coordinators where chapter_id = ?1 and profile_id = ?2').bind(c.id, profileId).first();
    if (k) out.push(...takeSpaceStatements(env, c.space_id, k), env.DB.prepare('delete from chapter_coordinators where chapter_id = ?1 and profile_id = ?2').bind(c.id, profileId));
  }
  return out;
}

/** POST /chapters/:id/leadership/:role/step-down: one click; the holder gives up the role. Logged. */
async function stepDown({ env, actor, params }) {
  if (!(await chapterRolesOn(env))) return offResponse();
  return run(async () => {
    const v = await viewerOf(env, actor);
    const c = await loadChapter(env, params.id);
    const role = String(params.role ?? '');
    if (!ROLES.includes(role)) refuse('Pick a role.');
    const held = await holders(env, c.id);
    if (!held[role].some((h) => h.profile_id === v.id)) refuse('You don’t hold this role.');
    const s = await roleSettings(env);
    await env.DB.batch([
      ...(await endStatements(env, c, v.id, role, 'stepped_down', nowIso())),
      auditStatement(env, v.id, 'site', `Stepped down as ${titleOf(s, role)} of the ${c.name} chapter`, { kind: 'chapter', target: c.id }),
    ]);
    return json(true);
  });
}

/** GET /admin/chapter-leadership/applications: the Super Admin's queue (pending first, then the last 50 decided). */
async function applications({ env }) {
  const { results } = await env.DB.prepare(`select a.*, c.name as chapter_name, c.slug as chapter_slug from chapter_role_applications a
    join chapters c on c.id = a.chapter_id order by case a.status when 'pending' then 0 else 1 end, a.created_at desc limit 200`).all();
  const s = await roleSettings(env);
  const people = new Map((await byIds(env, 'select id, display_name, handle from profiles where id in ({ids})', results.map((r) => r.profile_id))).map((p) => [p.id, p]));
  return json(results.map((a) => ({
    id: a.id, chapter_id: a.chapter_id, chapter_name: a.chapter_name, chapter_slug: a.chapter_slug, role: a.role, title: titleOf(s, a.role),
    profile_id: a.profile_id, name: people.get(a.profile_id)?.display_name ?? null, handle: people.get(a.profile_id)?.handle ?? null,
    why: a.why, availability: a.availability, agreement: a.agreement, status: a.status, created_at: a.created_at, decided_at: a.decided_at,
    // Chapter elections: an application in an opening is made eligible, not approved.
    opening_id: a.opening_id ?? null, eligible: Boolean(a.eligible_at),
  })));
}

/**
 * POST /admin/chapter-leadership/applications/:id/decide { approve }: the Super Admin only (owner rule; the route's
 * superAdmin rule answers 403 to everyone else). Approving starts a term (6 months by default) within the per-role cap;
 * for the Chapter Producer it makes them a coordinator, moderating the chapter's Room. The applicant gets a notice;
 * the audit line names the Super Admin as the actor.
 */
async function decide({ env, actor, params, request }) {
  if (!(await chapterRolesOn(env))) return offResponse();
  return run(async () => {
    const v = await viewerOf(env, actor);
    const { approve } = await readJson(request);
    if (typeof approve !== 'boolean') refuse('Approve or decline.');
    const a = isId(params.id) ? await env.DB.prepare('select * from chapter_role_applications where id = ?1').bind(params.id).first() : null;
    if (!a) refuse('That application isn’t here.');
    if (a.status !== 'pending') refuse('That application was already answered.');
    if (approve && (await decidedByElection(env, a))) refuse('This role is filled by election: mark them eligible instead.');
    const c = await loadChapter(env, a.chapter_id);
    const s = await roleSettings(env);
    const title = titleOf(s, a.role);
    const who = (await env.DB.prepare('select display_name, deleted_at from profiles where id = ?1').bind(a.profile_id).first());
    const now = nowIso();
    const answered = env.DB.prepare("update chapter_role_applications set status = ?2, decided_at = ?3, decided_by = ?4 where id = ?1 and status = 'pending'")
      .bind(a.id, approve ? 'approved' : 'declined', now, v.id);
    const notice = env.DB.prepare("insert into notifications (profile_id, kind, actor_id, detail, link, created_at) values (?1, 'chapter_role', ?2, ?3, ?4, ?5)")
      .bind(a.profile_id, v.id, approve ? `approved:${a.role}` : `declined:${a.role}`, `/chapters/${c.slug}`, now);
    if (!approve) {
      await env.DB.batch([answered, notice, auditStatement(env, v.id, 'site', `Declined ${who?.display_name ?? 'a member'} as ${title} of the ${c.name} chapter`, { kind: 'chapter', target: c.id, detail: { application: a.id } })]);
      return json(true);
    }
    if (!who || who.deleted_at || c.archived_at) refuse('That member or chapter isn’t here any more.');
    const held = await holders(env, c.id);
    if (held[a.role].some((h) => h.profile_id === a.profile_id)) refuse('They already hold this role.');
    if (held[a.role].length >= s.per_role) refuse(`${title} already has ${s.per_role} people. Someone has to step down first.`);
    const { ends, statements } = await grantStatements(env, c, a.profile_id, a.role, v.id, s);
    const out = [answered, notice, ...statements];
    out.push(auditStatement(env, v.id, 'site', `Approved ${who.display_name} as ${title} of the ${c.name} chapter`, { kind: 'chapter', target: c.id, detail: { application: a.id, until: ends } }));
    await env.DB.batch(out);
    return json(true);
  });
}

/**
 * The statements that give a member a role for one term: the term row, and for the Chapter Producer the coordinator role
 * with its Room moderation. Used by approving (here) and by elections (chapterElections.js).
 */
export async function grantStatements(env, c, profileId, role, actorId, s) {
  const now = nowIso();
  const ends = new Date(Date.now() + s.term_months * 30.44 * DAY).toISOString();
  const statements = [env.DB.prepare('insert into chapter_roles (id, chapter_id, profile_id, role, started_at, ends_at, granted_by) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
    .bind(crypto.randomUUID(), c.id, profileId, role, now, ends, actorId)];
  if (role === 'chapter' && !(await isCoordinator(env, c.id, profileId))) {
    statements.push(env.DB.prepare('insert or ignore into chapter_coordinators (chapter_id, profile_id, added_at) values (?1, ?2, ?3)').bind(c.id, profileId, now));
    statements.push(...(await giveSpaceStatements(env, c.id, c.space_id, profileId)));
  }
  return { ends, statements };
}

/** GET/PUT /admin/chapter-leadership/settings: titles, thresholds, term, cap and reminder (the Super Admin). */
async function getSettings({ env }) {
  const { updated_by: _x, id: _y, ...s } = await roleSettings(env);
  return json(s);
}
async function putSettings({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    const s = await roleSettings(env);
    const next = { ...s };
    const problems = [];
    for (const role of ROLES) {
      const k = `title_${role}`;
      if (k in d) { const t = btrim(String(d[k] ?? '')); if (chars(t) < 2 || chars(t) > 60) problems.push('Each title is 2 to 60 characters.'); else next[k] = t; }
    }
    const num = (k, lo, hi, words) => {
      if (!(k in d)) return;
      const n = Number(d[k]);
      if (!Number.isInteger(n) || n < lo || n > hi) problems.push(words); else next[k] = n;
    };
    num('call_producer_at', 1, 100000, 'The Chapter Producer call needs a whole number of members.');
    num('call_others_at', 1, 100000, 'The other calls need a whole number of members.');
    num('term_months', 1, 36, 'Terms are 1 to 36 months.');
    num('per_role', 1, 5, 'Each role can have 1 to 5 people.');
    num('remind_days', 1, 180, 'Reminders go 1 to 180 days before a term ends.');
    num('apply_days', 1, 60, 'Applications stay open 1 to 60 days.');
    num('vote_days', 1, 60, 'Voting lasts 1 to 60 days.');
    num('voter_min_age_days', 0, 365, 'Voters’ accounts need to be 0 to 365 days old.');
    num('min_votes', 1, 1000, 'The fewest votes for a result is 1 to 1000.');
    if (problems.length) throw new Problems([...new Set(problems)]);
    await env.DB.batch([
      env.DB.prepare(`update chapter_role_settings set title_chapter = ?1, title_events = ?2, title_outreach = ?3, title_challenge = ?4, call_producer_at = ?5,
        call_others_at = ?6, term_months = ?7, per_role = ?8, remind_days = ?9, updated_at = ?10, updated_by = ?11, apply_days = ?12, vote_days = ?13,
        voter_min_age_days = ?14, min_votes = ?15 where id = 1`)
        .bind(next.title_chapter, next.title_events, next.title_outreach, next.title_challenge, next.call_producer_at, next.call_others_at, next.term_months,
          next.per_role, next.remind_days, nowIso(), actor.id, next.apply_days ?? 7, next.vote_days ?? 7, next.voter_min_age_days ?? 30, next.min_votes ?? 3),
      auditStatement(env, actor.id, 'settings', 'Changed the chapter leadership settings', { before: s, after: next }),
    ]);
    return json(true);
  });
}

/**
 * The daily job ('0 9 * * *'): reminds holders whose term ends within remind_days (once per term), ends terms that ran
 * out (the Chapter Producer stops coordinating), and checks the leadership calls of every open chapter.
 */
export async function runChapterRoles(env, at = new Date()) {
  if (!(await chapterRolesOn(env))) return { status: 200, body: { skipped: 'Chapter leadership is switched off.' } };
  const s = await roleSettings(env);
  const now = at.toISOString();
  const soon = new Date(at.getTime() + s.remind_days * DAY).toISOString();
  const { results: due } = await env.DB.prepare(`select r.*, c.slug from chapter_roles r join chapters c on c.id = r.chapter_id
    where r.ended_at is null and r.reminded_at is null and r.ends_at <= ?1 and r.ends_at > ?2`).bind(soon, now).all();
  for (const r of due) {
    await env.DB.batch([
      env.DB.prepare('update chapter_roles set reminded_at = ?2 where id = ?1 and reminded_at is null').bind(r.id, now),
      env.DB.prepare("insert into notifications (profile_id, kind, detail, link, created_at) values (?1, 'chapter_role', ?2, ?3, ?4)")
        .bind(r.profile_id, `renew:${r.role}:${r.ends_at.slice(0, 10)}`, `/chapters/${r.slug}`, now),
    ]);
  }
  const { results: over } = await env.DB.prepare('select * from chapter_roles where ended_at is null and ends_at <= ?1').bind(now).all();
  for (const r of over) {
    const c = await loadChapter(env, r.chapter_id);
    await env.DB.batch([
      ...(await endStatements(env, c, r.profile_id, r.role, 'expired', now)),
      auditStatement(env, null, 'site', `A ${titleOf(s, r.role)} term ended in the ${c.name} chapter`, { kind: 'profile', target: r.profile_id }),
    ]);
  }
  const { results: open } = await env.DB.prepare('select id from chapters where archived_at is null and is_open = 1').all();
  for (const c of open) await checkLeadershipCalls(env, c.id, at);
  await advanceOpenings(env, at);
  return { status: 200, body: { reminded: due.length, ended: over.length } };
}

/** The coordinator role was taken away in Admin (removeCoordinator): its Chapter Producer term ends too. */
export const endProducerTermStatement = (env, chapterId, profileId, at) =>
  env.DB.prepare("update chapter_roles set ended_at = ?3, ended_reason = 'removed' where chapter_id = ?1 and profile_id = ?2 and role = 'chapter' and ended_at is null")
    .bind(chapterId, profileId, at);

const R = (method, path, allow, handler) => ({ method, path, module: 'chapters', allow, handler });
export const chapterRoleRoutes = [
  R('GET', '/chapters/:id/leadership', anyone, leadership),
  R('POST', '/chapters/:id/leadership/apply', member, apply),
  R('POST', '/chapters/:id/leadership/:role/step-down', member, stepDown),
  // The Super Admin only: everyone else, coordinators and Chapter Producers included, gets 403 from the route's rule.
  R('GET', '/admin/chapter-leadership/applications', superAdmin, applications),
  R('POST', '/admin/chapter-leadership/applications/:id/decide', superAdmin, decide),
  R('GET', '/admin/chapter-leadership/settings', superAdmin, getSettings),
  R('PUT', '/admin/chapter-leadership/settings', superAdmin, putSettings),
];
