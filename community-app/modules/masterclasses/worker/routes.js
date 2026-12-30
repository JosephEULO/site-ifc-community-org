// masterclasses' data-service routes (Collective+ module 05, LEARN-002). Mounted by `pnpm gen:modules`; the switch (and
// its parent, events) is checked before each handler runs and again, with the member level, by requireLevel. Uses the
// data service only through its public door.
import { HttpError, auditStatement, json, levelAccess, member, moderator, nowIso, readJson, requireLevel } from '../../../cloudflare/data/src/public.js';

const ID = 'masterclasses';
const BASE = '/m/masterclasses';
/** A masterclass marked "Collective+" needs Emerging (stored as storyteller) for its recording. */
export const PLUS_RULE = Object.freeze({ kind: 'min', tier: 'storyteller', below: 'locked' });

const isTeam = (actor) => actor?.signedIn && !actor.viewAs && (actor.role === 'moderator' || actor.role === 'super_admin');

async function gate(env, actor, { staff = false } = {}) {
  const refused = await requireLevel(env, actor, ID);
  if (!refused) return null;
  if (staff && refused.status === 403 && isTeam(actor)) return null;
  return refused;
}

// A member is shown only while they are a live, visible member: not deleted, removed, an AI account or hibernated.
const VISIBLE = (p) => `${p}.deleted_at is null and ${p}.trashed_at is null and ${p}.is_ai = 0
  and not exists (select 1 from member_activity hib where hib.profile_id = ${p}.id and hib.hibernated_at is not null)`;
// …and neither side has blocked the other.
const NOT_BLOCKED = (p) => `not exists (select 1 from member_blocks b where (b.blocker_id = ?1 and b.blocked_id = ${p}.id) or (b.blocker_id = ${p}.id and b.blocked_id = ?1))`;

// Members see public events only (no Room's private events), approved, not removed, not demo.
// Challenge kickoff and screening events follow the Challenges switch, as on the Events pages (events.js canSee).
const LISTED = `e.trashed_at is null and e.approval = 'approved' and coalesce(e.is_demo, 0) = 0 and e.space_id is null
  and (exists (select 1 from community_modules cm where cm.id = 'challenges' and cm.enabled = 1)
    or not exists (select 1 from challenges c where c.kickoff_event_id = e.id or c.screening_event_id = e.id))`;

/** Whether the owner's member level for Events (Admin › Modules, module_access) keeps this member out of events. */
async function eventsLocked(env, actor) {
  const row = await env.DB.prepare("select rule from module_access where module_id = 'events'").first();
  let rule = null;
  try { rule = row?.rule ? JSON.parse(row.rule) : null; } catch { rule = null; }
  return Boolean(rule) && (await levelAccess(env, actor, rule)) === 'locked';
}

const SELECT = `select e.id, e.title, e.summary, e.starts_at, e.ends_at, e.online, e.location, e.status,
    m.instructor_name, m.instructor_bio, m.recording_url, m.plus_only,
    case when ip.id is not null and ${VISIBLE('ip')} and ${NOT_BLOCKED('ip')} then ip.display_name end as instructor_member_name,
    case when ip.id is not null and ${VISIBLE('ip')} and ${NOT_BLOCKED('ip')} then ip.handle end as instructor_handle
  from masterclasses m join events e on e.id = m.event_id left join profiles ip on ip.id = m.instructor_profile_id`;

const endOf = (r) => r.ends_at ?? r.starts_at;

/** One masterclass as a member sees it: the recording only once it has ended, and only at the level it needs. */
export function shape(r, { now, plusAllowed }) {
  const ended = endOf(r) < now;
  const allowed = !r.plus_only || plusAllowed;
  return {
    eventId: r.id, title: r.title, summary: r.summary, startsAt: r.starts_at, endsAt: r.ends_at, online: r.online === 1,
    location: r.location, status: r.status, plusOnly: r.plus_only === 1, ended,
    instructor: { name: r.instructor_member_name ?? (r.instructor_name || null), handle: r.instructor_handle ?? null, bio: r.instructor_bio },
    recording: ended && allowed ? r.recording_url ?? null : null,
    recordingLocked: Boolean(ended && r.recording_url && !allowed),
  };
}

const httpsUrl = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim();
  if (!/^https:\/\/[^\s]+$/.test(s) || s.length > 500) throw new HttpError(400, 'bad_recording_url');
  return s;
};

export const routes = [
  {
    method: 'GET', path: `${BASE}/list`, module: ID, allow: member,
    handler: async ({ env, actor }) => {
      const refused = await gate(env, actor);
      if (refused) return refused;
      if (await eventsLocked(env, actor)) return json({ upcoming: [], past: [] });
      const now = nowIso();
      const plusAllowed = (await levelAccess(env, actor, PLUS_RULE)) === 'full';
      const { results } = await env.DB.prepare(`${SELECT} where ${LISTED} order by e.starts_at limit 200`).bind(actor.id).all();
      const all = results.map((r) => shape(r, { now, plusAllowed }));
      return json({
        upcoming: all.filter((m) => !m.ended && m.status !== 'cancelled'),
        past: all.filter((m) => m.ended).reverse(),
      });
    },
  },
  {
    method: 'GET', path: `${BASE}/item/:id`, module: ID, allow: member,
    handler: async ({ env, actor, params }) => {
      const refused = await gate(env, actor);
      if (refused) return refused;
      if (await eventsLocked(env, actor)) return json({ error: 'not_found' }, 404);
      const r = await env.DB.prepare(`${SELECT} where e.id = ?2 and ${LISTED}`).bind(actor.id, params.id).first();
      if (!r) return json({ error: 'not_found' }, 404);
      const plusAllowed = (await levelAccess(env, actor, PLUS_RULE)) === 'full';
      return json({ masterclass: shape(r, { now: nowIso(), plusAllowed }) });
    },
  },

  // Staff: pick an event and make it a masterclass, or stop. Every change is in the Audit log.
  {
    method: 'GET', path: `${BASE}/manage/events`, module: ID, allow: moderator,
    handler: async ({ env, actor }) => {
      const refused = await gate(env, actor, { staff: true });
      if (refused) return refused;
      const since = new Date(Date.now() - 180 * 864e5).toISOString();
      const { results } = await env.DB.prepare(`select e.id, e.title, e.starts_at, e.space_id, m.event_id is not null as is_masterclass,
          m.instructor_profile_id, m.instructor_name, m.instructor_bio, m.recording_url, m.plus_only, ip.display_name as instructor_member_name
        from events e left join masterclasses m on m.event_id = e.id left join profiles ip on ip.id = m.instructor_profile_id
        where e.trashed_at is null and coalesce(e.is_demo, 0) = 0 and e.starts_at >= ?1 order by e.starts_at desc limit 200`).bind(since).all();
      return json({ events: results.map((r) => ({
        eventId: r.id, title: r.title, startsAt: r.starts_at, inRoom: Boolean(r.space_id), isMasterclass: r.is_masterclass === 1,
        instructorProfileId: r.instructor_profile_id, instructorMemberName: r.instructor_member_name, instructorName: r.instructor_name ?? '',
        instructorBio: r.instructor_bio ?? '', recordingUrl: r.recording_url, plusOnly: r.plus_only === 1,
      })) });
    },
  },
  {
    method: 'PUT', path: `${BASE}/manage/:id`, module: ID, allow: moderator,
    handler: async ({ env, actor, params, request }) => {
      const refused = await gate(env, actor, { staff: true });
      if (refused) return refused;
      const event = await env.DB.prepare('select id, title from events where id = ?1 and trashed_at is null').bind(params.id).first();
      if (!event) return json({ error: 'not_found' }, 404);
      const b = await readJson(request);
      let profileId = null;
      if (b.instructorHandle) {
        const p = await env.DB.prepare(`select id from profiles p where handle = ?1 and ${VISIBLE('p')}`).bind(String(b.instructorHandle).replace(/^@/, '').trim()).first();
        if (!p) throw new HttpError(400, 'instructor_not_found');
        profileId = p.id;
      } else if (b.instructorProfileId) {
        const p = await env.DB.prepare(`select id from profiles p where id = ?1 and ${VISIBLE('p')}`).bind(String(b.instructorProfileId)).first();
        if (!p) throw new HttpError(400, 'instructor_not_found');
        profileId = p.id;
      }
      const name = typeof b.instructorName === 'string' ? b.instructorName.trim().slice(0, 120) : '';
      if (!profileId && !name) throw new HttpError(400, 'instructor_needed');
      const row = {
        instructor_profile_id: profileId, instructor_name: name,
        instructor_bio: typeof b.instructorBio === 'string' ? b.instructorBio.trim().slice(0, 600) : '',
        recording_url: httpsUrl(b.recordingUrl), plus_only: b.plusOnly ? 1 : 0,
      };
      const before = await env.DB.prepare('select * from masterclasses where event_id = ?1').bind(event.id).first();
      await env.DB.batch([
        env.DB.prepare(`insert into masterclasses (event_id, instructor_profile_id, instructor_name, instructor_bio, recording_url, plus_only, created_by, updated_at)
          values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) on conflict (event_id) do update set instructor_profile_id = excluded.instructor_profile_id,
          instructor_name = excluded.instructor_name, instructor_bio = excluded.instructor_bio, recording_url = excluded.recording_url,
          plus_only = excluded.plus_only, updated_at = excluded.updated_at`)
          .bind(event.id, row.instructor_profile_id, row.instructor_name, row.instructor_bio, row.recording_url, row.plus_only, actor.id, nowIso()),
        auditStatement(env, actor.id, 'masterclasses', before ? `Changed the masterclass “${event.title}”` : `Made “${event.title}” a masterclass`, {
          kind: 'event', target: event.id, before: before ?? null, after: row, action: before ? 'edit' : 'create',
        }),
      ]);
      return json({ ok: true });
    },
  },
  {
    method: 'DELETE', path: `${BASE}/manage/:id`, module: ID, allow: moderator,
    handler: async ({ env, actor, params }) => {
      const refused = await gate(env, actor, { staff: true });
      if (refused) return refused;
      const before = await env.DB.prepare('select m.*, e.title from masterclasses m join events e on e.id = m.event_id where m.event_id = ?1').bind(params.id).first();
      if (!before) return json({ error: 'not_found' }, 404);
      // The event itself stays; only its masterclass details go.
      await env.DB.batch([
        env.DB.prepare('delete from masterclasses where event_id = ?1').bind(params.id),
        auditStatement(env, actor.id, 'masterclasses', `“${before.title}” is no longer a masterclass`, { kind: 'event', target: params.id, before, action: 'delete' }),
      ]);
      return json({ ok: true });
    },
  },
];
