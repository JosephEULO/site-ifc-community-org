// What the blended member banner adds to a profile (kit module profile_banner_blend, BANNER-001): a member's connections
// and their festival laurels. Exported to the module through src/public.js; nothing here runs while its switch is off.
//
// Connections are otherwise seen only by the two people in them (people.js). The owner chose on Dec 31, 2026 to show a
// member's connections to signed-in members on this banner, with a setting to hide them. So, on top of the usual rule
// (both people here, no block between them, demo people only while demo content is on):
//   - nothing when the reader and the member have blocked each other,
//   - a person the reader has blocked, or who blocked the reader, isn't shown or counted,
//   - a person who hides their own connections isn't shown or counted on anyone else's banner either.
// The member sees all of their own, but for the last rule: a hibernated member (hibernation.js) is hidden from profile
// pages for everyone but staff, so they are on nobody's banner, and their own banner answers only themselves and staff.
import { demoOn } from '../profiles.js';
import { viewerOf } from '../posts.js';
import { moduleOn } from '../modules.js';
import { CONNECTION_SHOWS, blockedBetween, connectionsOn } from './people.js';
import { filmDetailsOn } from './filmDetails.js';
import { readableFilms, watcher } from './films.js';
import { hiddenFrom, hideHibernatedSql } from './hibernation.js';

const parse = (s) => { if (s == null) return null; try { return JSON.parse(s); } catch { return null; } };

/** A member whose profile is here for this reader: not deleted, trashed or hibernated, not an AI guide, demo people only while demo is on. */
export async function shownProfile(env, actor, id) {
  const p = typeof id === 'string' ? await env.DB.prepare('select is_ai, is_demo from profiles where id = ?1 and deleted_at is null and trashed_at is null').bind(id).first() : null;
  if (!p || (await hiddenFrom(env, actor, id))) return false;
  return p.is_demo === 1 ? demoOn(env) : p.is_ai !== 1;
}

/** ?1 the member, ?2 demo on (CONNECTION_SHOWS), ?3 the reader. */
const SHOWN = `from connections c join profiles f on f.id = case when c.requester_id = ?1 then c.addressee_id else c.requester_id end
  where ?1 in (c.requester_id, c.addressee_id) and c.status = 'accepted' and ${CONNECTION_SHOWS}
    and (?3 = ?1 or (
      not exists (select 1 from member_blocks b where (b.blocker_id = ?3 and b.blocked_id = f.id) or (b.blocker_id = f.id and b.blocked_id = ?3))
      and not exists (select 1 from profile_banner_blend_settings s where s.profile_id = f.id and s.show_connections = 0)))`;
/** A picture to draw: they have one and haven't switched it off. */
const HAS_FACE = "(f.avatar is not null and f.avatar <> 'null' and coalesce(f.show_avatar, 1) = 1)";

/** { count, faces: [{ id, handle, displayName, avatar }] }, people with a picture first, then the newest; or null. */
export async function profileConnections(env, actor, memberId, limit) {
  if (!actor.signedIn || !(await connectionsOn(env))) return null;
  if (actor.id !== memberId && (await blockedBetween(env, actor.id, memberId))) return null;
  const binds = [memberId, (await demoOn(env)) ? 1 : 0, actor.id];
  const shown = `${SHOWN}${await hideHibernatedSql(env, actor, 'f')}`;
  const [n, faces] = await Promise.all([
    env.DB.prepare(`select count(*) as n ${shown}`).bind(...binds).first(),
    env.DB.prepare(`select f.id, f.handle, f.display_name, case when ${HAS_FACE} then f.avatar end as avatar ${shown}
      order by ${HAS_FACE} desc, coalesce(c.responded_at, c.created_at) desc, f.id limit ?4`).bind(...binds, limit).all(),
  ]);
  return { count: n.n, faces: faces.results.map((f) => ({ id: f.id, handle: f.handle, displayName: f.display_name, avatar: parse(f.avatar) })) };
}

const yearOf = (iso) => { const y = Number(String(iso ?? '').slice(0, 4)); return Number.isInteger(y) && y > 0 ? y : null; };
/** The name on laurels the community gave itself (a film award). */
const OURS = 'indie film collective';

/**
 * A member's laurels, newest year first, the same one once: [{ award, festival, year }].
 *   - the festivals and awards on listed Screening Room films they submitted or are credited on (screening_film_details);
 *     a credit from someone they have blocked, or who blocked them, gives none, and neither does an award or a credit
 *     the filmmaker added that the team hasn't checked yet (filmDetails.js; LAUREL-001),
 *   - the awards the Super Admin gave their listed films,
 *   - the awards their challenge entries won, once the results are published.
 * Only from films this reader may watch, and only while each feature is on.
 */
export async function profileLaurels(env, actor, memberId, limit) {
  const v = await viewerOf(env, actor);
  const c = await watcher(env, v);
  const [details, challenges] = await Promise.all([filmDetailsOn(env), moduleOn(env, 'challenges')]);
  const credited = `exists (select 1 from json_each(case when json_valid(f.film_people) then f.film_people else '[]' end) x where json_extract(x.value, '$.member_id') = ?8 and json_extract(x.value, '$.unchecked') is null)
    and not exists (select 1 from member_blocks b where (b.blocker_id = ?8 and b.blocked_id = f.owner_id) or (b.blocker_id = f.owner_id and b.blocked_id = ?8))`;
  const films = await readableFilms(env, c, `f.status = 'listed' and (f.owner_id = ?8${details ? ` or (f.kind = 'screening' and ${credited})` : ''})`, [memberId]);
  const out = [];
  if (details) {
    for (const f of films) {
      if (f.kind !== 'screening') continue;
      const list = parse(f.laurels);
      if (Array.isArray(list)) for (const l of list) if (l?.festival && (f.owner_id === memberId || !l.unchecked)) out.push({ award: String(l.award ?? ''), festival: String(l.festival), year: Number.isInteger(l.year) ? l.year : null });
    }
  }
  const own = films.filter((f) => f.owner_id === memberId).map((f) => f.id);
  if (own.length) {
    const given = await env.DB.prepare('select title, created_at from film_awards where film_id in (select value from json_each(?1))').bind(JSON.stringify(own)).all();
    for (const a of given.results) out.push({ award: a.title, festival: OURS, year: yearOf(a.created_at) });
  }
  if (challenges) {
    const won = await env.DB.prepare(`select e.award, h.title, h.deadline_at from challenge_entries e join challenges h on h.id = e.challenge_id
      where e.entrant_id = ?1 and e.hidden = 0 and e.award <> '' and h.published = 1 and h.results_published = 1 and (h.is_demo = 0 or ?2 = 1)`)
      .bind(memberId, v.demo ? 1 : 0).all();
    for (const e of won.results) out.push({ award: e.award, festival: e.title, year: yearOf(e.deadline_at) });
  }
  const seen = new Set();
  return out.filter((l) => {
    const k = `${l.award}|${l.festival}|${l.year ?? ''}`.toLowerCase();
    return seen.has(k) ? false : (seen.add(k), true);
  }).sort((a, b) => (b.year ?? 0) - (a.year ?? 0)).slice(0, limit);
}
