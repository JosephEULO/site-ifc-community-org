// Chapter elections (migration 0039; switch chapter_elections, off to start; owner, Dec 13, 2026). Only while chapter
// leadership (chapter_roles) is on too. While elections are off, the Super Admin simply approves among the applicants.
//
// An "opening" follows one role being filled in one chapter:
//   applying  7 days (apply_days) from the first application. The Super Admin marks who is ELIGIBLE; nobody else is ever
//             on a ballot. Then: none eligible → done; one → they get the role; two (and two free places) → both are
//             offered co-producing; three or more → voting.
//   offer     'pre': both accept → both get the role; either declines → voting between the two.
//             'tie': all tied accept → they all get the role (if there's room); any declines → the Super Admin decides.
//             'runner_up': accept → co-producer; decline → done.
//   voting    7 days (vote_days). Voters: active members of the chapter (session used or a post or comment in the last
//             90 days) with accounts at least 30 days old (voter_min_age_days). Candidates may vote. One vote each.
//             One notice when it opens, one reminder in the last 24 hours.
//   confirm   a clear winner: the Super Admin confirms before the role is granted; then the runner-up is offered
//             co-producing if a place is free.
//   deciding  fewer than 3 votes (min_votes), or a tie nobody resolved: the Super Admin decides.
//
// SECRET BALLOT: a vote writes chapter_election_voters (that this member voted) and chapter_election_tallies (+1 for a
// candidate) in one batch. There is no row linking the two, so neither the vote API, Admin, nor the audit ever has
// who voted for whom. The audit records only "Voted in the X election" and the final counts.
import { anyone, member, superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { Problems } from '../rules/profile.js';
import { viewerOf, byIds } from '../posts.js';
import { gateOpen } from '../modules.js';
import { canSee, chaptersOn, loadChapter } from './chapters.js';
import { ROLES, chapterRolesOn, grantStatements, holders, roleSettings, titleOf } from './chapterRoles.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const DAY = 86400e3;

/** Off to start (a missing row reads as off); only while chapter leadership and chapters are on too. */
export async function chapterElectionsOn(env) {
  const row = await env.DB.prepare("select enabled from community_modules where id = 'chapter_elections'").first();
  return row?.enabled === 1 && (await gateOpen(env, 'chapter_elections')) && (await chapterRolesOn(env));
}
const offResponse = () => json({ error: 'module_off', errors: ['Chapter elections are switched off right now.'] }, 404);

const liveOpening = (env, chapterId, role) =>
  env.DB.prepare("select * from chapter_role_openings where chapter_id = ?1 and role = ?2 and state <> 'done'").bind(chapterId, role).first();

/**
 * Called by chapterRoles.js when a member applies while elections are on: the application joins the role's opening, or
 * starts one (applications open for apply_days). Refused while the role is already past applying (offer, vote, decision).
 */
export async function attachApplication(env, chapterId, role, applicationId, at = new Date()) {
  if (!(await chapterElectionsOn(env))) return;
  const open = await liveOpening(env, chapterId, role);
  if (open && open.state !== 'applying') return;
  let id = open?.id;
  if (!id) {
    const s = await roleSettings(env);
    id = crypto.randomUUID();
    await env.DB.prepare(`insert or ignore into chapter_role_openings (id, chapter_id, role, state, opened_at, applications_close_at) values (?1, ?2, ?3, 'applying', ?4, ?5)`)
      .bind(id, chapterId, role, at.toISOString(), new Date(at.getTime() + s.apply_days * DAY).toISOString()).run();
    id = (await liveOpening(env, chapterId, role))?.id ?? id;
  }
  await env.DB.prepare('update chapter_role_applications set opening_id = ?2 where id = ?1').bind(applicationId, id).run();
}

/** Whether the role is past applying, so new applications wait for the next opening (chapterRoles.js refuses them). */
export async function roleBeingDecided(env, chapterId, role) {
  if (!(await chapterElectionsOn(env))) return false;
  const open = await liveOpening(env, chapterId, role);
  return Boolean(open && open.state !== 'applying');
}
/** Whether an application belongs to a live opening, where the election, not a plain approval, decides (chapterRoles.js). */
export async function decidedByElection(env, application) {
  if (!application.opening_id || !(await chapterElectionsOn(env))) return false;
  return Boolean(await env.DB.prepare("select 1 from chapter_role_openings where id = ?1 and state <> 'done'").bind(application.opening_id).first());
}

/** Is this member allowed to vote in this chapter's elections right now: a member, active in 90 days, account old enough. */
async function mayVote(env, chapterId, profileId, s, at = new Date()) {
  const since = new Date(at.getTime() - 90 * DAY).toISOString();
  const sessionSince = new Date(at.getTime() - 60 * DAY).toISOString();
  const oldEnough = new Date(at.getTime() - s.voter_min_age_days * DAY).toISOString();
  return Boolean(await env.DB.prepare(`select 1 from chapter_members m join profiles p on p.id = m.profile_id
    where m.chapter_id = ?1 and m.profile_id = ?2 and p.deleted_at is null and p.trashed_at is null and p.is_ai = 0 and coalesce(p.is_demo, 0) = 0
      and p.created_at <= ?5 and (exists (select 1 from sessions x where x.profile_id = p.id and x.expires_at > ?4)
        or exists (select 1 from posts x where x.author_id = p.id and x.created_at > ?3)
        or exists (select 1 from comments x where x.author_id = p.id and x.created_at > ?3))`).bind(chapterId, profileId, since, sessionSince, oldEnough).first());
}
/** Everyone who may vote, for the notices (same rule as mayVote). */
async function voters(env, chapterId, s, at = new Date()) {
  const { results } = await env.DB.prepare('select profile_id from chapter_members where chapter_id = ?1').bind(chapterId).all();
  const out = [];
  for (const r of results) if (await mayVote(env, chapterId, r.profile_id, s, at)) out.push(r.profile_id);
  return out;
}

const eligibleOf = async (env, openingId) => (await env.DB.prepare(
  "select * from chapter_role_applications where opening_id = ?1 and status = 'pending' and eligible_at is not null order by created_at").bind(openingId).all()).results;
/** When an opening ends, applications still waiting in it are answered: not chosen this time. */
const restDeclined = (env, openingId, at) =>
  env.DB.prepare("update chapter_role_applications set status = 'declined', decided_at = ?2 where opening_id = ?1 and status = 'pending'").bind(openingId, at);
const notice = (env, profileId, detail, link, at) =>
  env.DB.prepare("insert into notifications (profile_id, kind, detail, link, created_at) values (?1, 'chapter_role', ?2, ?3, ?4)").bind(profileId, detail, link, at);

/** Grants one eligible application's role (approved by whoever made it eligible, or by `actorId` when given). */
async function grantApplication(env, c, a, s, actorId, now, words) {
  const { statements } = await grantStatements(env, c, a.profile_id, a.role, actorId ?? a.eligible_by, s);
  const who = await env.DB.prepare('select display_name from profiles where id = ?1').bind(a.profile_id).first();
  return [
    ...statements,
    env.DB.prepare("update chapter_role_applications set status = 'approved', decided_at = ?2, decided_by = ?3 where id = ?1").bind(a.id, now, actorId ?? a.eligible_by),
    notice(env, a.profile_id, `approved:${a.role}`, `/chapters/${c.slug}`, now),
    auditStatement(env, actorId ?? a.eligible_by, 'site', `${words}: ${who?.display_name ?? 'a member'} is ${titleOf(s, a.role)} of the ${c.name} chapter`, { kind: 'chapter', target: c.id, detail: { application: a.id } }),
  ];
}

async function startVoting(env, o, c, s, candidates, at) {
  const now = at.toISOString();
  const closes = new Date(at.getTime() + s.vote_days * DAY).toISOString();
  const link = `/chapters/${c.slug}`;
  await env.DB.batch([
    env.DB.prepare("update chapter_role_openings set state = 'voting', voting_closes_at = ?2 where id = ?1").bind(o.id, closes),
    ...candidates.map((a) => env.DB.prepare('insert or ignore into chapter_election_tallies (opening_id, application_id, votes) values (?1, ?2, 0)').bind(o.id, a.id)),
    auditStatement(env, null, 'site', `Voting opened for ${titleOf(s, o.role)} of the ${c.name} chapter`, { kind: 'chapter', target: c.id, detail: { opening: o.id, candidates: candidates.length } }),
  ]);
  for (const p of await voters(env, c.id, s, at)) await notice(env, p, `vote_open:${o.role}`, link, now).run();
}

/** Moves one opening on as far as it can go now. Safe to call again: every step checks the state it starts from. */
export async function advanceOpening(env, openingId, at = new Date()) {
  const o = await env.DB.prepare('select * from chapter_role_openings where id = ?1').bind(openingId).first();
  if (!o || o.state === 'done') return null;
  const c = await loadChapter(env, o.chapter_id);
  const s = await roleSettings(env);
  const now = at.toISOString();
  const held = await holders(env, c.id);
  const free = s.per_role - held[o.role].length;
  const done = (outcome) => [
    env.DB.prepare("update chapter_role_openings set state = 'done', outcome = ?2, resolved_at = ?3 where id = ?1").bind(o.id, outcome, now),
    restDeclined(env, o.id, now),
  ];

  if (o.state === 'applying') {
    if (now < o.applications_close_at) return o.state;
    const eligible = await eligibleOf(env, o.id);
    if (eligible.length === 0 || free <= 0) { await env.DB.batch(done(eligible.length ? 'no_place' : 'no_candidates')); return 'done'; }
    if (eligible.length === 1) {
      await env.DB.batch([...(await grantApplication(env, c, eligible[0], s, null, now, 'The only eligible applicant')), ...done('single')]);
      return 'done';
    }
    if (eligible.length === 2 && free >= 2) {
      await env.DB.batch([
        env.DB.prepare("update chapter_role_openings set state = 'offer' where id = ?1").bind(o.id),
        ...eligible.map((a) => env.DB.prepare("insert or ignore into chapter_role_offers (opening_id, application_id, kind) values (?1, ?2, 'pre')").bind(o.id, a.id)),
        ...eligible.map((a) => notice(env, a.profile_id, `offer:${o.role}`, `/chapters/${c.slug}`, now)),
      ]);
      return 'offer';
    }
    await startVoting(env, o, c, s, eligible, at);
    return 'voting';
  }

  if (o.state === 'offer') {
    const { results: offers } = await env.DB.prepare('select * from chapter_role_offers where opening_id = ?1').bind(o.id).all();
    const kind = offers.some((x) => x.kind === 'runner_up') ? 'runner_up' : offers.some((x) => x.kind === 'tie') ? 'tie' : 'pre';
    const these = offers.filter((x) => x.kind === kind);
    if (these.some((x) => x.answer === null) && !these.some((x) => x.answer === 'declined')) return o.state;
    const apps = (await byIds(env, 'select * from chapter_role_applications where id in ({ids})', these.map((x) => x.application_id)));
    if (kind === 'runner_up') {
      const a = apps[0];
      await env.DB.batch(these[0].answer === 'accepted' && free >= 1
        ? [...(await grantApplication(env, c, a, s, o.resolved_by, now, 'Runner-up, co-producing')), ...done('runner_up_accepted')]
        : done('runner_up_declined'));
      return 'done';
    }
    if (these.every((x) => x.answer === 'accepted') && free >= these.length) {
      const out = [];
      for (const a of apps) out.push(...(await grantApplication(env, c, a, s, null, now, kind === 'tie' ? 'Tied, co-producing' : 'Co-producing')));
      await env.DB.batch([...out, ...done(kind === 'tie' ? 'tie_coproduce' : 'coproduce')]);
      return 'done';
    }
    if (kind === 'pre') { await startVoting(env, o, c, s, await eligibleOf(env, o.id), at); return 'voting'; }
    await env.DB.prepare("update chapter_role_openings set state = 'deciding', outcome = 'tie' where id = ?1").bind(o.id).run();
    return 'deciding';
  }

  if (o.state === 'voting') {
    const reminderAt = new Date(Date.parse(o.voting_closes_at) - DAY).toISOString();
    if (now < o.voting_closes_at) {
      if (now >= reminderAt && !o.reminded_at) {
        const r = await env.DB.prepare('update chapter_role_openings set reminded_at = ?2 where id = ?1 and reminded_at is null').bind(o.id, now).run();
        if (r.meta.changes) {
          const voted = new Set((await env.DB.prepare('select profile_id from chapter_election_voters where opening_id = ?1').bind(o.id).all()).results.map((x) => x.profile_id));
          for (const p of await voters(env, c.id, s, at)) if (!voted.has(p)) await notice(env, p, `vote_remind:${o.role}`, `/chapters/${c.slug}`, now).run();
        }
      }
      return o.state;
    }
    // Voting closed: the counts become the result. Names and counts are logged; who voted for whom never existed.
    const { results: tallies } = await env.DB.prepare('select application_id, votes from chapter_election_tallies where opening_id = ?1 order by votes desc').bind(o.id).all();
    const total = tallies.reduce((n, t) => n + t.votes, 0);
    const names = new Map((await byIds(env, `select a.id, p.display_name from chapter_role_applications a join profiles p on p.id = a.profile_id where a.id in ({ids})`,
      tallies.map((t) => t.application_id))).map((r) => [r.id, r.display_name]));
    const counts = tallies.map((t) => `${names.get(t.application_id) ?? 'a member'} ${t.votes}`).join(', ');
    const top = tallies.filter((t) => t.votes === tallies[0]?.votes);
    const out = [
      env.DB.prepare('update chapter_role_openings set tallies = ?2 where id = ?1').bind(o.id, JSON.stringify(tallies)),
      auditStatement(env, null, 'site', `Voting closed for ${titleOf(s, o.role)} of the ${c.name} chapter: ${counts} (${total} votes)`, { kind: 'chapter', target: c.id, detail: { opening: o.id, tallies } }),
    ];
    if (total < s.min_votes) {
      out.push(env.DB.prepare("update chapter_role_openings set state = 'deciding', outcome = 'low_turnout' where id = ?1").bind(o.id));
      await env.DB.batch(out); return 'deciding';
    }
    if (top.length > 1) {
      out.push(env.DB.prepare("update chapter_role_openings set state = 'offer', outcome = 'tie' where id = ?1").bind(o.id));
      const tied = await byIds(env, 'select * from chapter_role_applications where id in ({ids})', top.map((t) => t.application_id));
      for (const a of tied) {
        out.push(env.DB.prepare("insert or ignore into chapter_role_offers (opening_id, application_id, kind) values (?1, ?2, 'tie')").bind(o.id, a.id));
        out.push(notice(env, a.profile_id, `offer:${o.role}`, `/chapters/${c.slug}`, now));
      }
      await env.DB.batch(out); return 'offer';
    }
    out.push(env.DB.prepare("update chapter_role_openings set state = 'confirm', winner_application = ?2 where id = ?1").bind(o.id, tallies[0].application_id));
    await env.DB.batch(out); return 'confirm';
  }
  return o.state;
}

/** The daily job (chapterRoles.js's runChapterRoles calls it): every live opening, as far as it can go. */
export async function advanceOpenings(env, at = new Date()) {
  if (!(await chapterElectionsOn(env))) return 0;
  const { results } = await env.DB.prepare("select id from chapter_role_openings where state in ('applying', 'offer', 'voting')").all();
  for (const r of results) await advanceOpening(env, r.id, at);
  return results.length;
}

// Members ---------------------------------------------------------------------------------------------------------------

const craftOf = async (env, ids) => new Map((await byIds(env, `select pr.profile_id, coalesce(pr.display_label, r.label) as label from profile_roles pr
  join roles r on r.id = pr.role_id where pr.rank = 1 and pr.profile_id in ({ids})`, ids)).map((r) => [r.profile_id, r.label]));

/**
 * GET /chapters/:id/leadership/elections: the chapter's live openings for the reader. While voting: the ballot (each
 * candidate's name, craft and "why you" note), whether the reader may vote and whether they have. Never any counts while
 * voting, and never anyone's choice.
 */
async function elections({ env, actor, params }) {
  if (!(await chapterElectionsOn(env))) return offResponse();
  return run(async () => {
    const v = await viewerOf(env, actor);
    const c = await loadChapter(env, params.id);
    const coords = (await env.DB.prepare('select profile_id from chapter_coordinators where chapter_id = ?1').bind(c.id).all()).results.map((r) => r.profile_id);
    if (!canSee(v, c, await chaptersOn(env), coords)) refuse('That chapter isn’t here.');
    const s = await roleSettings(env);
    const { results: open } = await env.DB.prepare("select * from chapter_role_openings where chapter_id = ?1 and state <> 'done' order by opened_at").bind(c.id).all();
    const out = [];
    for (const o of open) {
      const row = { id: o.id, role: o.role, title: titleOf(s, o.role), state: o.state, applications_close_at: o.applications_close_at, voting_closes_at: o.voting_closes_at,
        ballot: [], can_vote: false, has_voted: false, my_offer: null };
      if (o.state === 'voting') {
        const { results: cands } = await env.DB.prepare(`select a.id, a.profile_id, a.why, p.display_name from chapter_election_tallies t
          join chapter_role_applications a on a.id = t.application_id join profiles p on p.id = a.profile_id where t.opening_id = ?1 order by p.display_name`).bind(o.id).all();
        const crafts = await craftOf(env, cands.map((x) => x.profile_id));
        row.ballot = cands.map((x) => ({ application_id: x.id, name: x.display_name, craft: crafts.get(x.profile_id) ?? null, why: x.why }));
        if (v.signedIn) {
          row.has_voted = Boolean(await env.DB.prepare('select 1 from chapter_election_voters where opening_id = ?1 and profile_id = ?2').bind(o.id, v.id).first());
          row.can_vote = !row.has_voted && (await mayVote(env, c.id, v.id, s));
        }
      }
      if (v.signedIn) {
        const offer = await env.DB.prepare(`select f.kind from chapter_role_offers f join chapter_role_applications a on a.id = f.application_id
          where f.opening_id = ?1 and a.profile_id = ?2 and f.answer is null`).bind(o.id, v.id).first();
        row.my_offer = offer ? offer.kind : null;
      }
      out.push(row);
    }
    return json(out);
  });
}

/**
 * POST /chapters/:id/leadership/elections/:opening/vote { application }: one secret vote. The two writes share nothing
 * but the election: the voter row (no candidate) decides "once", and the tally gets +1 (no voter).
 */
async function vote({ env, actor, params, request }) {
  if (!(await chapterElectionsOn(env))) return offResponse();
  return run(async () => {
    const v = await viewerOf(env, actor);
    const { application } = await readJson(request);
    const o = isId(params.opening) ? await env.DB.prepare('select * from chapter_role_openings where id = ?1 and chapter_id = ?2').bind(params.opening, params.id).first() : null;
    if (!o || o.state !== 'voting' || nowIso() >= o.voting_closes_at) refuse('Voting isn’t open for this role.');
    const s = await roleSettings(env);
    if (!(await mayVote(env, o.chapter_id, v.id, s))) {
      refuse(`Voting is for active members of this chapter whose accounts are at least ${s.voter_min_age_days} days old.`);
    }
    if (!isId(application) || !(await env.DB.prepare('select 1 from chapter_election_tallies where opening_id = ?1 and application_id = ?2').bind(o.id, application).first())) {
      refuse('Pick someone on the ballot.');
    }
    const c = await loadChapter(env, o.chapter_id);
    try {
      await env.DB.batch([
        env.DB.prepare('insert into chapter_election_voters (opening_id, profile_id) values (?1, ?2)').bind(o.id, v.id),
        env.DB.prepare('update chapter_election_tallies set votes = votes + 1 where opening_id = ?1 and application_id = ?2').bind(o.id, application),
        auditStatement(env, v.id, 'site', `Voted in the ${titleOf(s, o.role)} election of the ${c.name} chapter`, { kind: 'chapter', target: c.id }),
      ]);
    } catch (e) {
      if (/UNIQUE|PRIMARY KEY|constraint/i.test(String(e?.message))) refuse('You’ve already voted in this election.');
      throw e;
    }
    return json(true);
  });
}

/** POST /chapters/:id/leadership/offers/:opening { accept }: a candidate answers a co-producing offer. */
async function answerOffer({ env, actor, params, request }) {
  if (!(await chapterElectionsOn(env))) return offResponse();
  return run(async () => {
    const v = await viewerOf(env, actor);
    const { accept } = await readJson(request);
    if (typeof accept !== 'boolean') refuse('Accept or decline.');
    const offer = isId(params.opening) ? await env.DB.prepare(`select f.* from chapter_role_offers f join chapter_role_applications a on a.id = f.application_id
      where f.opening_id = ?1 and a.profile_id = ?2 and a.chapter_id = ?3 and f.answer is null`).bind(params.opening, v.id, params.id).first() : null;
    if (!offer) refuse('There’s no offer waiting for you here.');
    await env.DB.prepare('update chapter_role_offers set answer = ?4, answered_at = ?5 where opening_id = ?1 and application_id = ?2 and kind = ?3 and answer is null')
      .bind(offer.opening_id, offer.application_id, offer.kind, accept ? 'accepted' : 'declined', nowIso()).run();
    await advanceOpening(env, offer.opening_id);
    return json(true);
  });
}

// The Super Admin -------------------------------------------------------------------------------------------------------

/** POST /admin/chapter-leadership/applications/:id/eligible { eligible }: who may be on the ballot (Super Admin only). */
async function markEligible({ env, actor, params, request }) {
  if (!(await chapterElectionsOn(env))) return offResponse();
  return run(async () => {
    const { eligible } = await readJson(request);
    if (typeof eligible !== 'boolean') refuse('Eligible or not.');
    const a = isId(params.id) ? await env.DB.prepare('select * from chapter_role_applications where id = ?1').bind(params.id).first() : null;
    if (!a || a.status !== 'pending' || !a.opening_id) refuse('That application isn’t waiting for an election.');
    const o = await env.DB.prepare('select state from chapter_role_openings where id = ?1').bind(a.opening_id).first();
    if (o?.state !== 'applying') refuse('Eligibility is set while applications are open.');
    const [c, s, who] = await Promise.all([loadChapter(env, a.chapter_id), roleSettings(env), env.DB.prepare('select display_name from profiles where id = ?1').bind(a.profile_id).first()]);
    await env.DB.batch([
      env.DB.prepare('update chapter_role_applications set eligible_at = ?2, eligible_by = ?3 where id = ?1').bind(a.id, eligible ? nowIso() : null, eligible ? actor.id : null),
      auditStatement(env, actor.id, 'site', `${eligible ? 'Made' : 'Took'} ${who?.display_name ?? 'a member'} ${eligible ? 'eligible' : 'off the eligible list'} for ${titleOf(s, a.role)} of the ${c.name} chapter`,
        { kind: 'chapter', target: c.id, detail: { application: a.id } }),
    ]);
    return json(true);
  });
}

/**
 * GET /admin/chapter-leadership/openings: each live or recent opening, its candidates (eligible or not) and, once voting
 * has closed, each candidate's count. There is no voter in any of it: the data to show who voted for whom doesn't exist.
 */
async function openings({ env }) {
  if (!(await chapterElectionsOn(env))) return offResponse();
  const s = await roleSettings(env);
  const { results } = await env.DB.prepare(`select o.*, c.name as chapter_name, c.slug as chapter_slug from chapter_role_openings o join chapters c on c.id = o.chapter_id
    order by case o.state when 'done' then 1 else 0 end, o.opened_at desc limit 100`).all();
  const out = [];
  for (const o of results) {
    const { results: apps } = await env.DB.prepare(`select a.id, a.profile_id, a.status, a.eligible_at, p.display_name from chapter_role_applications a
      join profiles p on p.id = a.profile_id where a.opening_id = ?1 order by a.created_at`).bind(o.id).all();
    const counts = new Map(o.tallies ? JSON.parse(o.tallies).map((t) => [t.application_id, t.votes]) : []);
    const voted = o.state === 'voting' ? (await env.DB.prepare('select count(*) as n from chapter_election_voters where opening_id = ?1').bind(o.id).first()).n : null;
    out.push({
      id: o.id, chapter_id: o.chapter_id, chapter_name: o.chapter_name, chapter_slug: o.chapter_slug, role: o.role, title: titleOf(s, o.role), state: o.state,
      outcome: o.outcome, applications_close_at: o.applications_close_at, voting_closes_at: o.voting_closes_at, winner_application: o.winner_application,
      // How many have voted so far (a number only), while voting.
      votes_cast: voted,
      candidates: apps.map((a) => ({ application_id: a.id, name: a.display_name, status: a.status, eligible: Boolean(a.eligible_at), votes: counts.has(a.id) ? counts.get(a.id) : null })),
    });
  }
  return json(out);
}

/**
 * POST /admin/chapter-leadership/openings/:id/confirm { application }: the Super Admin confirms the election's winner, or
 * decides after a low turnout or an unresolved tie. The role is granted; then the runner-up (a clear second) is offered
 * co-producing when a place is free.
 */
async function confirm({ env, actor, params, request }) {
  if (!(await chapterElectionsOn(env))) return offResponse();
  return run(async () => {
    const { application } = await readJson(request);
    const o = isId(params.id) ? await env.DB.prepare('select * from chapter_role_openings where id = ?1').bind(params.id).first() : null;
    if (!o || !['confirm', 'deciding'].includes(o.state)) refuse('There’s nothing to confirm for this role.');
    const a = isId(application) ? await env.DB.prepare("select * from chapter_role_applications where id = ?1 and opening_id = ?2 and status = 'pending' and eligible_at is not null").bind(application, o.id).first() : null;
    if (!a) refuse('Pick one of the eligible candidates.');
    const c = await loadChapter(env, o.chapter_id);
    const s = await roleSettings(env);
    const held = await holders(env, c.id);
    if (held[o.role].length >= s.per_role) refuse(`${titleOf(s, o.role)} already has ${s.per_role} people. Someone has to step down first.`);
    const now = nowIso();
    const out = await grantApplication(env, c, a, s, actor.id, now, o.state === 'confirm' ? 'Confirmed the election' : 'Decided');
    // The runner-up: a clear second place in the counts, offered co-producing if a place is still free after this one.
    const tallies = o.tallies ? JSON.parse(o.tallies) : [];
    const rest = tallies.filter((t) => t.application_id !== a.id);
    const second = rest.length && (rest.length === 1 || rest[0].votes > rest[1].votes) ? rest[0] : null;
    if (o.state === 'confirm' && second && held[o.role].length + 1 < s.per_role) {
      const r = await env.DB.prepare('select profile_id from chapter_role_applications where id = ?1').bind(second.application_id).first();
      out.push(env.DB.prepare("update chapter_role_openings set state = 'offer', winner_application = ?2, resolved_by = ?3 where id = ?1").bind(o.id, a.id, actor.id));
      out.push(env.DB.prepare("insert or ignore into chapter_role_offers (opening_id, application_id, kind) values (?1, ?2, 'runner_up')").bind(o.id, second.application_id));
      if (r) out.push(notice(env, r.profile_id, `offer:${o.role}`, `/chapters/${c.slug}`, now));
    } else {
      out.push(env.DB.prepare("update chapter_role_openings set state = 'done', winner_application = ?2, outcome = coalesce(outcome, 'elected'), resolved_at = ?3, resolved_by = ?4 where id = ?1")
        .bind(o.id, a.id, now, actor.id));
      out.push(restDeclined(env, o.id, now));
    }
    await env.DB.batch(out);
    return json(true);
  });
}

const R = (method, path, allow, handler) => ({ method, path, module: 'chapters', allow, handler });
export const chapterElectionRoutes = [
  R('GET', '/chapters/:id/leadership/elections', anyone, elections),
  R('POST', '/chapters/:id/leadership/elections/:opening/vote', member, vote),
  R('POST', '/chapters/:id/leadership/offers/:opening', member, answerOffer),
  // The Super Admin only (owner rule): everyone else gets 403 from the route's rule.
  R('POST', '/admin/chapter-leadership/applications/:id/eligible', superAdmin, markEligible),
  R('GET', '/admin/chapter-leadership/openings', superAdmin, openings),
  R('POST', '/admin/chapter-leadership/openings/:id/confirm', superAdmin, confirm),
];
export { ROLES };
