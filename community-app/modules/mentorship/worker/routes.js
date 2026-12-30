// mentorship's data-service routes (Collective+ module 06, LEARN-003). Mounted by `pnpm gen:modules`; the switch is
// checked before each handler runs and again, with the member level, by requireLevel. Uses the data service only
// through its public door.
import { HttpError, auditStatement, json, member, moderator, nowIso, readJson, requireLevel } from '../../../cloudflare/data/src/public.js';

const ID = 'mentorship';
const BASE = '/m/mentorship';
/** Requests a mentee may have waiting at once. */
export const MAX_PENDING = 3;

const isTeam = (actor) => Boolean(actor?.signedIn && !actor.viewAs && (actor.role === 'moderator' || actor.role === 'super_admin'));

async function gate(env, actor, { staff = false } = {}) {
  const refused = await requireLevel(env, actor, ID);
  if (!refused) return null;
  if (staff && refused.status === 403 && isTeam(actor)) return null;
  return refused;
}

// A member is shown only while they are a live, visible member: not deleted, removed, an AI account or hibernated.
const VISIBLE = (p) => `${p}.deleted_at is null and ${p}.trashed_at is null and ${p}.is_ai = 0
  and not exists (select 1 from member_activity hib where hib.profile_id = ${p}.id and hib.hibernated_at is not null)`;
/** Neither side has blocked the other. `me` is the bind slot of the viewer's id. */
const NOT_BLOCKED = (p, me = '?1') => `not exists (select 1 from member_blocks b where (b.blocker_id = ${me} and b.blocked_id = ${p}.id) or (b.blocker_id = ${p}.id and b.blocked_id = ${me}))`;

const list = (v, max, each) => (Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim().slice(0, each)).filter(Boolean))].slice(0, max) : []);
const parse = (s) => { try { return JSON.parse(s); } catch { return []; } };

async function blockedBetween(env, a, b) {
  return Boolean(await env.DB.prepare('select 1 from member_blocks where (blocker_id = ?1 and blocked_id = ?2) or (blocker_id = ?2 and blocked_id = ?1)').bind(a, b).first());
}
async function visible(env, id) {
  return Boolean(await env.DB.prepare(`select 1 from profiles p where p.id = ?1 and ${VISIBLE('p')}`).bind(id).first());
}
async function activeCount(env, mentorId) {
  return (await env.DB.prepare("select count(*) as n from mentorships where mentor_id = ?1 and status = 'active'").bind(mentorId).first()).n;
}

/** A pairing the actor may open: one they are in, or any one for the team. Null otherwise. */
async function pairFor(env, actor, id) {
  const m = await env.DB.prepare('select * from mentorships where id = ?1').bind(id).first();
  if (!m) return null;
  if (m.mentor_id === actor.id || m.mentee_id === actor.id || isTeam(actor)) return m;
  return null;
}

const personOut = (row, prefix) => (row[`${prefix}_name`] ? { id: row[`${prefix}_id`], name: row[`${prefix}_name`], handle: row[`${prefix}_handle`] } : null);

const PAIR_SELECT = `select m.*,
    case when ${VISIBLE('a')} then a.display_name end as mentor_name, case when ${VISIBLE('a')} then a.handle end as mentor_handle,
    case when ${VISIBLE('e')} then e.display_name end as mentee_name, case when ${VISIBLE('e')} then e.handle end as mentee_handle
  from mentorships m join profiles a on a.id = m.mentor_id join profiles e on e.id = m.mentee_id`;

const pairOut = (m) => ({
  id: m.id, status: m.status, startedAt: m.started_at, endedAt: m.ended_at, endReason: m.end_reason,
  checkinEveryDays: m.checkin_every_days, lastCheckinAt: m.last_checkin_at,
  nextCheckinAt: m.status === 'active' ? new Date(Date.parse(m.last_checkin_at ?? m.started_at) + m.checkin_every_days * 864e5).toISOString() : null,
  mentor: personOut(m, 'mentor'), mentee: personOut(m, 'mentee'),
});

export const routes = [
  // Approved mentors with room for a mentee, live and visible, not blocked either way, never yourself.
  {
    method: 'GET', path: `${BASE}/mentors`, module: ID, allow: member,
    handler: async ({ env, actor, url }) => {
      const refused = await gate(env, actor);
      if (refused) return refused;
      const topic = (url.searchParams.get('topic') ?? '').trim().toLowerCase().slice(0, 40);
      const { results } = await env.DB.prepare(`select mp.*, p.display_name, p.handle,
          (select count(*) from mentorships x where x.mentor_id = mp.profile_id and x.status = 'active') as active
        from mentor_profiles mp join profiles p on p.id = mp.profile_id
        where mp.status = 'approved' and p.id <> ?1 and ${VISIBLE('p')} and ${NOT_BLOCKED('p')}
        order by mp.updated_at desc limit 200`).bind(actor.id).all();
      const mentors = results
        .map((r) => ({ id: r.profile_id, name: r.display_name, handle: r.handle, topics: parse(r.topics), roles: parse(r.roles), bio: r.bio, capacity: r.capacity, open: Math.max(0, r.capacity - r.active) }))
        .filter((m) => m.open > 0 && (!topic || m.topics.some((t) => t.toLowerCase().includes(topic))));
      return json({ mentors });
    },
  },
  // Everything about the member's own mentoring: their mentor profile, requests both ways, and pairings.
  {
    method: 'GET', path: `${BASE}/me`, module: ID, allow: member,
    handler: async ({ env, actor }) => {
      const refused = await gate(env, actor);
      if (refused) return refused;
      const [mine, sent, received, pairs] = await Promise.all([
        env.DB.prepare('select * from mentor_profiles where profile_id = ?1').bind(actor.id).first(),
        env.DB.prepare(`select r.*, case when ${VISIBLE('p')} then p.display_name end as other_name, case when ${VISIBLE('p')} then p.handle end as other_handle
          from mentorship_requests r join profiles p on p.id = r.mentor_id where r.mentee_id = ?1 order by r.created_at desc limit 50`).bind(actor.id).all(),
        env.DB.prepare(`select r.*, p.display_name as other_name, p.handle as other_handle
          from mentorship_requests r join profiles p on p.id = r.mentee_id
          where r.mentor_id = ?1 and r.status = 'pending' and ${VISIBLE('p')} and ${NOT_BLOCKED('p')} order by r.created_at`).bind(actor.id).all(),
        env.DB.prepare(`${PAIR_SELECT} where (m.mentor_id = ?1 or m.mentee_id = ?1) order by m.status, m.started_at desc limit 50`).bind(actor.id).all(),
      ]);
      const reqOut = (r) => ({ id: r.id, note: r.note, status: r.status, createdAt: r.created_at, other: r.other_name ? { name: r.other_name, handle: r.other_handle } : null });
      return json({
        mentor: mine ? { topics: parse(mine.topics), roles: parse(mine.roles), bio: mine.bio, capacity: mine.capacity, status: mine.status } : null,
        sent: sent.results.map(reqOut), received: received.results.map(reqOut),
        pairs: pairs.results.map((m) => ({ ...pairOut(m), you: m.mentor_id === actor.id ? 'mentor' : 'mentee' })),
      });
    },
  },
  // Opt in as a mentor, change the profile, or pause. A new mentor waits for the team (status pending).
  {
    method: 'POST', path: `${BASE}/mentors/me`, module: ID, allow: member,
    handler: async ({ env, actor, request }) => {
      const refused = await gate(env, actor);
      if (refused) return refused;
      const b = await readJson(request);
      const topics = list(b.topics, 8, 40);
      if (!topics.length) throw new HttpError(400, 'topics_needed');
      const roles = list(b.roles, 6, 40);
      const bio = typeof b.bio === 'string' ? b.bio.trim().slice(0, 800) : '';
      const capacity = Number.isInteger(b.capacity) ? Math.max(1, Math.min(10, b.capacity)) : 2;
      const before = await env.DB.prepare('select status from mentor_profiles where profile_id = ?1').bind(actor.id).first();
      if (before?.status === 'removed') return json({ error: 'mentor_removed', errors: ['The team took you off the mentor list. Write to them to talk about it.'] }, 403);
      // An approved mentor stays approved when they edit; pausing and coming back from a pause never needs the team again.
      const status = b.paused ? 'paused' : before && before.status !== 'pending' ? 'approved' : 'pending';
      await env.DB.prepare(`insert into mentor_profiles (profile_id, topics, roles, bio, capacity, status, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        on conflict (profile_id) do update set topics = excluded.topics, roles = excluded.roles, bio = excluded.bio, capacity = excluded.capacity,
        status = excluded.status, updated_at = excluded.updated_at`).bind(actor.id, JSON.stringify(topics), JSON.stringify(roles), bio, capacity, status, nowIso()).run();
      return json({ status });
    },
  },
  {
    method: 'POST', path: `${BASE}/requests`, module: ID, allow: member,
    handler: async ({ env, actor, request }) => {
      const refused = await gate(env, actor);
      if (refused) return refused;
      const b = await readJson(request);
      const mentorId = typeof b.mentorId === 'string' ? b.mentorId : '';
      const note = typeof b.note === 'string' ? b.note.trim().slice(0, 600) : '';
      if (!note) throw new HttpError(400, 'note_needed');
      if (mentorId === actor.id) throw new HttpError(400, 'not_yourself');
      const mentor = await env.DB.prepare(`select mp.capacity, s.who_can_message from mentor_profiles mp join profiles p on p.id = mp.profile_id
        left join account_settings s on s.profile_id = p.id where mp.profile_id = ?1 and mp.status = 'approved' and ${VISIBLE('p')}`).bind(mentorId).first();
      // A blocked pair reads like a mentor who isn't listed, so a block is never revealed.
      if (!mentor || await blockedBetween(env, actor.id, mentorId)) return json({ error: 'not_found' }, 404);
      if (mentor.who_can_message === 'nobody') return json({ error: 'not_accepting', errors: ['This mentor isn’t taking messages right now.'] }, 409);
      if (await activeCount(env, mentorId) >= mentor.capacity) return json({ error: 'mentor_full', errors: ['This mentor has no room for a new mentee right now.'] }, 409);
      if (await env.DB.prepare("select 1 from mentorships where mentor_id = ?1 and mentee_id = ?2 and status = 'active'").bind(mentorId, actor.id).first()) return json({ error: 'already_paired' }, 409);
      if (await env.DB.prepare("select 1 from mentorship_requests where mentor_id = ?1 and mentee_id = ?2 and status = 'pending'").bind(mentorId, actor.id).first()) return json({ error: 'already_asked' }, 409);
      const pending = (await env.DB.prepare("select count(*) as n from mentorship_requests where mentee_id = ?1 and status = 'pending'").bind(actor.id).first()).n;
      if (pending >= MAX_PENDING) return json({ error: 'too_many_requests', errors: [`You can have ${MAX_PENDING} requests waiting at once.`] }, 409);
      const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
      await env.DB.prepare('insert into mentorship_requests (id, mentee_id, mentor_id, note) values (?1, ?2, ?3, ?4)').bind(id, actor.id, mentorId, note).run();
      return json({ id }, 201);
    },
  },
  {
    method: 'POST', path: `${BASE}/requests/:id/:action`, module: ID, allow: member,
    handler: async ({ env, actor, params }) => {
      const refused = await gate(env, actor);
      if (refused) return refused;
      const r = await env.DB.prepare("select * from mentorship_requests where id = ?1 and status = 'pending'").bind(params.id).first();
      if (!r) return json({ error: 'not_found' }, 404);
      const at = nowIso();
      if (params.action === 'withdraw') {
        if (r.mentee_id !== actor.id) return json({ error: 'not_found' }, 404);
        await env.DB.prepare("update mentorship_requests set status = 'withdrawn', decided_at = ?2 where id = ?1").bind(r.id, at).run();
        return json({ status: 'withdrawn' });
      }
      if (r.mentor_id !== actor.id || !['accept', 'decline'].includes(params.action)) return json({ error: 'not_found' }, 404);
      if (params.action === 'decline') {
        await env.DB.prepare("update mentorship_requests set status = 'declined', decided_at = ?2 where id = ?1").bind(r.id, at).run();
        return json({ status: 'declined' });
      }
      if (!(await visible(env, r.mentee_id)) || await blockedBetween(env, r.mentor_id, r.mentee_id)) return json({ error: 'not_found' }, 404);
      const cap = (await env.DB.prepare('select capacity from mentor_profiles where profile_id = ?1').bind(actor.id).first())?.capacity ?? 0;
      if (await activeCount(env, actor.id) >= cap) return json({ error: 'mentor_full', errors: ['You have as many mentees as you said you’d take. Raise the number in Be a mentor first.'] }, 409);
      const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
      await env.DB.batch([
        env.DB.prepare("update mentorship_requests set status = 'accepted', decided_at = ?2 where id = ?1").bind(r.id, at),
        env.DB.prepare('insert into mentorships (id, request_id, mentor_id, mentee_id, started_at) values (?1, ?2, ?3, ?4, ?5)').bind(id, r.id, r.mentor_id, r.mentee_id, at),
        // The note that asked becomes the first message of the pair's thread.
        env.DB.prepare('insert into mentorship_messages (mentorship_id, author_id, body, created_at) values (?1, ?2, ?3, ?4)').bind(id, r.mentee_id, r.note, r.created_at),
      ]);
      return json({ status: 'accepted', pairId: id });
    },
  },
  {
    method: 'GET', path: `${BASE}/pairs/:id`, module: ID, allow: member,
    handler: async ({ env, actor, params }) => {
      const refused = await gate(env, actor, { staff: true });
      if (refused) return refused;
      const found = await pairFor(env, actor, params.id);
      if (!found) return json({ error: 'not_found' }, 404);
      const inPair = found.mentor_id === actor.id || found.mentee_id === actor.id;
      // The team reads a pair's private thread only while someone in it has an open report, and every read is logged.
      if (!inPair) {
        const report = await env.DB.prepare("select id from mentorship_reports where mentorship_id = ?1 and status = 'open' limit 1").bind(found.id).first();
        if (!report) return json({ error: 'report_needed', errors: ['A pairing’s messages are private. The team can read them only while a report about it is open.'] }, 403);
        await auditStatement(env, actor.id, 'mentorship', 'Read a reported mentorship thread', { kind: 'mentorship', target: found.id, detail: { report: report.id }, action: 'view' }).run();
      }
      const pair = await env.DB.prepare(`${PAIR_SELECT} where m.id = ?1`).bind(params.id).first();
      const { results } = await env.DB.prepare(`select id, author_id, body, created_at from mentorship_messages
        where mentorship_id = ?1 and hidden_at is null order by created_at limit 500`).bind(params.id).all();
      const other = pair.mentor_id === actor.id ? pair.mentee_id : pair.mentor_id;
      const blocked = inPair && await blockedBetween(env, actor.id, other);
      return json({
        pair: pairOut(pair), you: pair.mentor_id === actor.id ? 'mentor' : pair.mentee_id === actor.id ? 'mentee' : 'team',
        canWrite: pair.status === 'active' && !blocked && (pair.mentor_id === actor.id || pair.mentee_id === actor.id),
        messages: results.map((m) => ({ id: m.id, mine: m.author_id === actor.id, by: m.author_id === pair.mentor_id ? 'mentor' : m.author_id === pair.mentee_id ? 'mentee' : 'team', body: m.body, at: m.created_at })),
      });
    },
  },
  {
    method: 'POST', path: `${BASE}/pairs/:id/messages`, module: ID, allow: member,
    handler: async ({ env, actor, params, request }) => {
      const refused = await gate(env, actor);
      if (refused) return refused;
      const p = await pairFor(env, actor, params.id);
      if (!p || (p.mentor_id !== actor.id && p.mentee_id !== actor.id)) return json({ error: 'not_found' }, 404);
      if (p.status !== 'active') return json({ error: 'pair_ended' }, 409);
      const other = p.mentor_id === actor.id ? p.mentee_id : p.mentor_id;
      if (await blockedBetween(env, actor.id, other)) return json({ error: 'blocked', errors: ['You can’t write in this thread right now.'] }, 403);
      const b = await readJson(request);
      const body = typeof b.body === 'string' ? b.body.trim().slice(0, 2000) : '';
      if (!body) throw new HttpError(400, 'body_needed');
      const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
      await env.DB.prepare('insert into mentorship_messages (id, mentorship_id, author_id, body) values (?1, ?2, ?3, ?4)').bind(id, p.id, actor.id, body).run();
      return json({ id }, 201);
    },
  },
  {
    method: 'POST', path: `${BASE}/pairs/:id/checkin`, module: ID, allow: member,
    handler: async ({ env, actor, params, request }) => {
      const refused = await gate(env, actor);
      if (refused) return refused;
      const p = await pairFor(env, actor, params.id);
      if (!p || (p.mentor_id !== actor.id && p.mentee_id !== actor.id)) return json({ error: 'not_found' }, 404);
      if (p.status !== 'active') return json({ error: 'pair_ended' }, 409);
      const b = await readJson(request);
      const every = Number.isInteger(b.everyDays) ? Math.max(7, Math.min(60, b.everyDays)) : p.checkin_every_days;
      const at = nowIso();
      await env.DB.prepare('update mentorships set last_checkin_at = ?2, checkin_every_days = ?3 where id = ?1').bind(p.id, at, every).run();
      return json({ lastCheckinAt: at, checkinEveryDays: every });
    },
  },
  {
    method: 'POST', path: `${BASE}/pairs/:id/end`, module: ID, allow: member,
    handler: async ({ env, actor, params, request }) => {
      const refused = await gate(env, actor, { staff: true });
      if (refused) return refused;
      const p = await pairFor(env, actor, params.id);
      if (!p) return json({ error: 'not_found' }, 404);
      if (p.status !== 'active') return json({ error: 'pair_ended' }, 409);
      const b = await readJson(request);
      const reason = typeof b.reason === 'string' ? b.reason.trim().slice(0, 300) : '';
      const byTeam = p.mentor_id !== actor.id && p.mentee_id !== actor.id;
      const stmts = [env.DB.prepare("update mentorships set status = 'ended', ended_at = ?2, ended_by = ?3, end_reason = ?4 where id = ?1").bind(p.id, nowIso(), actor.id, reason)];
      if (byTeam) stmts.push(auditStatement(env, actor.id, 'mentorship', 'Ended a mentorship pairing', { kind: 'mentorship', target: p.id, after: { reason }, action: 'edit' }));
      await env.DB.batch(stmts);
      return json({ status: 'ended' });
    },
  },
  {
    method: 'POST', path: `${BASE}/pairs/:id/report`, module: ID, allow: member,
    handler: async ({ env, actor, params, request }) => {
      const refused = await gate(env, actor);
      if (refused) return refused;
      const p = await pairFor(env, actor, params.id);
      if (!p || (p.mentor_id !== actor.id && p.mentee_id !== actor.id)) return json({ error: 'not_found' }, 404);
      const b = await readJson(request);
      const reason = typeof b.reason === 'string' ? b.reason.trim().slice(0, 600) : '';
      if (!reason) throw new HttpError(400, 'reason_needed');
      await env.DB.prepare('insert into mentorship_reports (mentorship_id, reporter_id, reason) values (?1, ?2, ?3)').bind(p.id, actor.id, reason).run();
      return json({ ok: true }, 201);
    },
  },

  // The team: mentors waiting for approval, every pairing and open reports. Every change is in the Audit log.
  {
    method: 'GET', path: `${BASE}/manage`, module: ID, allow: moderator,
    handler: async ({ env, actor }) => {
      const refused = await gate(env, actor, { staff: true });
      if (refused) return refused;
      const [mentors, pairs, reports] = await Promise.all([
        env.DB.prepare(`select mp.*, p.display_name, p.handle from mentor_profiles mp join profiles p on p.id = mp.profile_id
          where mp.status <> 'removed' and p.deleted_at is null order by case mp.status when 'pending' then 0 else 1 end, mp.updated_at desc limit 300`).all(),
        env.DB.prepare(`${PAIR_SELECT} order by m.status, m.started_at desc limit 300`).all(),
        env.DB.prepare(`select r.id, r.mentorship_id, r.reason, r.created_at, p.display_name as reporter_name from mentorship_reports r
          left join profiles p on p.id = r.reporter_id where r.status = 'open' order by r.created_at`).all(),
      ]);
      return json({
        mentors: mentors.results.map((m) => ({ id: m.profile_id, name: m.display_name, handle: m.handle, topics: parse(m.topics), roles: parse(m.roles), bio: m.bio, capacity: m.capacity, status: m.status })),
        pairs: pairs.results.map(pairOut),
        reports: reports.results.map((r) => ({ id: r.id, pairId: r.mentorship_id, reason: r.reason, at: r.created_at, reporter: r.reporter_name ?? null })),
      });
    },
  },
  {
    method: 'POST', path: `${BASE}/manage/mentors/:id`, module: ID, allow: moderator,
    handler: async ({ env, actor, params, request }) => {
      const refused = await gate(env, actor, { staff: true });
      if (refused) return refused;
      const b = await readJson(request);
      if (!['approved', 'paused', 'removed'].includes(b.status)) throw new HttpError(400, 'bad_status');
      const before = await env.DB.prepare('select mp.status, p.display_name from mentor_profiles mp join profiles p on p.id = mp.profile_id where mp.profile_id = ?1').bind(params.id).first();
      if (!before) return json({ error: 'not_found' }, 404);
      await env.DB.batch([
        env.DB.prepare('update mentor_profiles set status = ?2, reviewed_by = ?3, reviewed_at = ?4, updated_at = ?4 where profile_id = ?1').bind(params.id, b.status, actor.id, nowIso()),
        auditStatement(env, actor.id, 'mentorship', `${b.status === 'approved' ? 'Approved' : b.status === 'paused' ? 'Paused' : 'Removed'} ${before.display_name} as a mentor`, {
          kind: 'profile', target: params.id, before: { status: before.status }, after: { status: b.status },
        }),
      ]);
      return json({ status: b.status });
    },
  },
  {
    method: 'POST', path: `${BASE}/manage/reports/:id/close`, module: ID, allow: moderator,
    handler: async ({ env, actor, params }) => {
      const refused = await gate(env, actor, { staff: true });
      if (refused) return refused;
      const r = await env.DB.prepare("select id, mentorship_id from mentorship_reports where id = ?1 and status = 'open'").bind(params.id).first();
      if (!r) return json({ error: 'not_found' }, 404);
      await env.DB.batch([
        env.DB.prepare("update mentorship_reports set status = 'closed', resolved_by = ?2, resolved_at = ?3 where id = ?1").bind(r.id, actor.id, nowIso()),
        auditStatement(env, actor.id, 'mentorship', 'Closed a mentorship report', { kind: 'mentorship', target: r.mentorship_id, action: 'edit' }),
      ]);
      return json({ ok: true });
    },
  },
];
