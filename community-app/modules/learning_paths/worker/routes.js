// learning_paths' data-service routes (Collective+ module 04, LEARN-001). Mounted by `pnpm gen:modules`; the switch is
// checked before each handler runs (moduleGate.js) and again, with the member level, by requireLevel. Uses the data service
// only through its public door.
import { HttpError, auditStatement, json, member, moderator, nowIso, readJson, requireLevel } from '../../../cloudflare/data/src/public.js';

const ID = 'learning_paths';
const BASE = '/m/learning-paths';
const KINDS = ['resource', 'event', 'challenge', 'video', 'lesson'];
const LEVELS = ['beginner', 'intermediate', 'advanced'];
const MAX_STEPS = 50;

const isTeam = (actor) => actor?.signedIn && !actor.viewAs && (actor.role === 'moderator' || actor.role === 'super_admin');

/** The switch and member level for members; the team passes the level (they write the paths), never a missing switch. */
async function gate(env, actor, { staff = false } = {}) {
  const refused = await requireLevel(env, actor, ID);
  if (!refused) return null;
  if (staff && refused.status === 403 && isTeam(actor)) return null;
  return refused;
}

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const slugOf = (s) => text(s, 60).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

/** Checks and tidies a path's fields from the request; throws 400 with the field's name when one is wrong. */
export function cleanPath(body, { partial = false } = {}) {
  const out = {};
  if (!partial || body.title !== undefined) {
    out.title = text(body.title, 120);
    if (!out.title) throw new HttpError(400, 'title_needed');
  }
  if (!partial || body.slug !== undefined || body.title !== undefined) {
    const slug = slugOf(body.slug ?? body.title ?? '');
    if (slug.length < 3) throw new HttpError(400, 'slug_too_short');
    out.slug = slug;
  }
  if (!partial || body.summary !== undefined) out.summary = text(body.summary, 600);
  if (!partial || body.level !== undefined) {
    out.level = body.level ?? 'beginner';
    if (!LEVELS.includes(out.level)) throw new HttpError(400, 'bad_level');
  }
  if (body.status !== undefined) {
    if (!['draft', 'published'].includes(body.status)) throw new HttpError(400, 'bad_status');
    out.status = body.status;
  }
  if (body.sort !== undefined) out.sort = Number.isInteger(body.sort) ? Math.max(-999, Math.min(999, body.sort)) : 0;
  return out;
}

/** Checks one step; returns the row to store. */
export function cleanStep(s) {
  if (!s || typeof s !== 'object') throw new HttpError(400, 'bad_step');
  if (!KINDS.includes(s.kind)) throw new HttpError(400, 'bad_step_kind');
  const title = text(s.title, 120);
  if (!title) throw new HttpError(400, 'step_title_needed');
  const step = { kind: s.kind, title, ref_id: null, url: null, body: '' };
  if (['resource', 'event', 'challenge'].includes(s.kind)) {
    step.ref_id = text(s.refId, 64);
    if (!step.ref_id) throw new HttpError(400, 'step_ref_needed');
  } else if (s.kind === 'video') {
    step.url = text(s.url, 500);
    if (!/^https:\/\/[^\s]+$/.test(step.url)) throw new HttpError(400, 'step_url_needed');
  } else {
    step.body = text(s.body, 4000);
    if (!step.body) throw new HttpError(400, 'step_body_needed');
  }
  return step;
}

const stepOut = (s, done) => ({ id: s.id, position: s.position, kind: s.kind, title: s.title, refId: s.ref_id, url: s.url, body: s.body, done: done.has(s.id) });

const pathOut = (p) => ({
  id: p.id, slug: p.slug, title: p.title, summary: p.summary, level: p.level, status: p.status, sort: p.sort,
  steps: p.steps ?? 0, done: p.done ?? 0, startedAt: p.started_at ?? null, completedAt: p.completed_at ?? null,
});

async function pathBySlug(env, slug, { drafts = false } = {}) {
  return env.DB.prepare(`select * from learning_paths where slug = ?1 and trashed_at is null${drafts ? '' : " and status = 'published'"}`).bind(slug).first();
}

/** Marks the path finished when every step is ticked, and not finished when one is unticked. Returns completed_at. */
async function settleCompletion(env, pathId, profileId) {
  const r = await env.DB.prepare(`select
      (select count(*) from learning_path_steps where path_id = ?1) as steps,
      (select count(*) from learning_path_step_done d join learning_path_steps s on s.id = d.step_id where s.path_id = ?1 and d.profile_id = ?2) as done`)
    .bind(pathId, profileId).first();
  const finished = r.steps > 0 && r.done >= r.steps;
  await env.DB.prepare(`update learning_path_progress set completed_at = case when ?3 = 1 then coalesce(completed_at, ?4) else null end
    where path_id = ?1 and profile_id = ?2`).bind(pathId, profileId, finished ? 1 : 0, nowIso()).run();
  const row = await env.DB.prepare('select completed_at from learning_path_progress where path_id = ?1 and profile_id = ?2').bind(pathId, profileId).first();
  return row?.completed_at ?? null;
}

export const routes = [
  {
    method: 'GET', path: `${BASE}/paths`, module: ID, allow: member,
    handler: async ({ env, actor }) => {
      const refused = await gate(env, actor);
      if (refused) return refused;
      const { results } = await env.DB.prepare(`select p.*,
          (select count(*) from learning_path_steps s where s.path_id = p.id) as steps,
          (select count(*) from learning_path_step_done d join learning_path_steps s on s.id = d.step_id where s.path_id = p.id and d.profile_id = ?1) as done,
          g.started_at, g.completed_at
        from learning_paths p left join learning_path_progress g on g.path_id = p.id and g.profile_id = ?1
        where p.status = 'published' and p.trashed_at is null order by p.sort, p.title`).bind(actor.id).all();
      return json({ paths: results.map(pathOut) });
    },
  },
  {
    method: 'GET', path: `${BASE}/paths/:slug`, module: ID, allow: member,
    handler: async ({ env, actor, params }) => {
      const refused = await gate(env, actor);
      if (refused) return refused;
      const p = await pathBySlug(env, params.slug, { drafts: isTeam(actor) });
      if (!p) return json({ error: 'not_found' }, 404);
      const [steps, done, progress] = await Promise.all([
        env.DB.prepare('select * from learning_path_steps where path_id = ?1 order by position').bind(p.id).all(),
        env.DB.prepare('select d.step_id from learning_path_step_done d join learning_path_steps s on s.id = d.step_id where s.path_id = ?1 and d.profile_id = ?2').bind(p.id, actor.id).all(),
        env.DB.prepare('select started_at, completed_at from learning_path_progress where path_id = ?1 and profile_id = ?2').bind(p.id, actor.id).first(),
      ]);
      const doneIds = new Set(done.results.map((d) => d.step_id));
      return json({
        path: pathOut({ ...p, steps: steps.results.length, done: doneIds.size, ...(progress ?? {}) }),
        steps: steps.results.map((s) => stepOut(s, doneIds)),
      });
    },
  },
  {
    method: 'POST', path: `${BASE}/paths/:slug/start`, module: ID, allow: member,
    handler: async ({ env, actor, params }) => {
      const refused = await gate(env, actor);
      if (refused) return refused;
      const p = await pathBySlug(env, params.slug);
      if (!p) return json({ error: 'not_found' }, 404);
      await env.DB.prepare('insert or ignore into learning_path_progress (path_id, profile_id, started_at) values (?1, ?2, ?3)').bind(p.id, actor.id, nowIso()).run();
      const row = await env.DB.prepare('select started_at, completed_at from learning_path_progress where path_id = ?1 and profile_id = ?2').bind(p.id, actor.id).first();
      return json({ startedAt: row.started_at, completedAt: row.completed_at });
    },
  },
  {
    method: 'POST', path: `${BASE}/steps/:id/done`, module: ID, allow: member,
    handler: async ({ env, actor, params, request }) => {
      const refused = await gate(env, actor);
      if (refused) return refused;
      const body = await readJson(request);
      const done = body.done !== false;
      const step = await env.DB.prepare(`select s.id, s.path_id from learning_path_steps s join learning_paths p on p.id = s.path_id
        where s.id = ?1 and p.status = 'published' and p.trashed_at is null`).bind(params.id).first();
      if (!step) return json({ error: 'not_found' }, 404);
      // Ticking a step starts the path, so a member never has to press Start first.
      await env.DB.prepare('insert or ignore into learning_path_progress (path_id, profile_id, started_at) values (?1, ?2, ?3)').bind(step.path_id, actor.id, nowIso()).run();
      if (done) await env.DB.prepare('insert or ignore into learning_path_step_done (step_id, profile_id, done_at) values (?1, ?2, ?3)').bind(step.id, actor.id, nowIso()).run();
      else await env.DB.prepare('delete from learning_path_step_done where step_id = ?1 and profile_id = ?2').bind(step.id, actor.id).run();
      const completedAt = await settleCompletion(env, step.path_id, actor.id);
      return json({ done, completedAt });
    },
  },

  // Staff: every path, drafts included, and writing them. Every change is in the Audit log.
  {
    method: 'GET', path: `${BASE}/manage`, module: ID, allow: moderator,
    handler: async ({ env, actor }) => {
      const refused = await gate(env, actor, { staff: true });
      if (refused) return refused;
      const { results } = await env.DB.prepare(`select p.*, (select count(*) from learning_path_steps s where s.path_id = p.id) as steps,
          (select count(*) from learning_path_progress g where g.path_id = p.id) as started,
          (select count(*) from learning_path_progress g where g.path_id = p.id and g.completed_at is not null) as finished
        from learning_paths p where p.trashed_at is null order by p.sort, p.title`).all();
      return json({ paths: results.map((p) => ({ ...pathOut(p), started: p.started, finished: p.finished })) });
    },
  },
  {
    method: 'POST', path: `${BASE}/manage/paths`, module: ID, allow: moderator,
    handler: async ({ env, actor, request }) => {
      const refused = await gate(env, actor, { staff: true });
      if (refused) return refused;
      const p = cleanPath(await readJson(request));
      if (await env.DB.prepare('select 1 from learning_paths where slug = ?1').bind(p.slug).first()) return json({ error: 'slug_taken' }, 409);
      const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
      await env.DB.batch([
        env.DB.prepare(`insert into learning_paths (id, slug, title, summary, level, status, sort, created_by) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`)
          .bind(id, p.slug, p.title, p.summary, p.level, p.status ?? 'draft', p.sort ?? 0, actor.id),
        auditStatement(env, actor.id, 'learning_paths', `Added the learning path “${p.title}”`, { kind: 'learning_path', target: id, after: p, action: 'create' }),
      ]);
      return json({ id, slug: p.slug }, 201);
    },
  },
  {
    method: 'PUT', path: `${BASE}/manage/paths/:id`, module: ID, allow: moderator,
    handler: async ({ env, actor, params, request }) => {
      const refused = await gate(env, actor, { staff: true });
      if (refused) return refused;
      const before = await env.DB.prepare('select * from learning_paths where id = ?1 and trashed_at is null').bind(params.id).first();
      if (!before) return json({ error: 'not_found' }, 404);
      const p = cleanPath(await readJson(request), { partial: true });
      if (p.slug && p.slug !== before.slug && await env.DB.prepare('select 1 from learning_paths where slug = ?1').bind(p.slug).first()) return json({ error: 'slug_taken' }, 409);
      const keys = Object.keys(p);
      if (!keys.length) return json({ ok: true });
      const sets = keys.map((k, i) => `${k} = ?${i + 2}`).join(', ');
      await env.DB.batch([
        env.DB.prepare(`update learning_paths set ${sets}, updated_at = ?${keys.length + 2} where id = ?1`).bind(params.id, ...keys.map((k) => p[k]), nowIso()),
        auditStatement(env, actor.id, 'learning_paths', `Changed the learning path “${p.title ?? before.title}”`, {
          kind: 'learning_path', target: params.id, before: Object.fromEntries(keys.map((k) => [k, before[k]])), after: p,
        }),
      ]);
      return json({ ok: true });
    },
  },
  {
    method: 'DELETE', path: `${BASE}/manage/paths/:id`, module: ID, allow: moderator,
    handler: async ({ env, actor, params }) => {
      const refused = await gate(env, actor, { staff: true });
      if (refused) return refused;
      const before = await env.DB.prepare('select id, title from learning_paths where id = ?1 and trashed_at is null').bind(params.id).first();
      if (!before) return json({ error: 'not_found' }, 404);
      // Trashed, not deleted: members' progress stays, and the path can be brought back by hand.
      await env.DB.batch([
        env.DB.prepare('update learning_paths set trashed_at = ?2, updated_at = ?2 where id = ?1').bind(params.id, nowIso()),
        auditStatement(env, actor.id, 'learning_paths', `Removed the learning path “${before.title}”`, { kind: 'learning_path', target: params.id, action: 'delete' }),
      ]);
      return json({ ok: true });
    },
  },
  {
    method: 'PUT', path: `${BASE}/manage/paths/:id/steps`, module: ID, allow: moderator,
    handler: async ({ env, actor, params, request }) => {
      const refused = await gate(env, actor, { staff: true });
      if (refused) return refused;
      const path = await env.DB.prepare('select id, title from learning_paths where id = ?1 and trashed_at is null').bind(params.id).first();
      if (!path) return json({ error: 'not_found' }, 404);
      const body = await readJson(request, 256 * 1024);
      if (!Array.isArray(body.steps) || body.steps.length > MAX_STEPS) throw new HttpError(400, 'bad_steps');
      const steps = body.steps.map(cleanStep);
      // Steps keep their ids (and so members' ticks) when an id is sent back; new steps get one; missing ones go.
      const existing = new Set((await env.DB.prepare('select id from learning_path_steps where path_id = ?1').bind(params.id).all()).results.map((r) => r.id));
      const keep = body.steps.map((s) => (typeof s.id === 'string' && existing.has(s.id) ? s.id : null));
      const ids = keep.map((k) => k ?? crypto.randomUUID().replace(/-/g, '').slice(0, 16));
      const gone = [...existing].filter((id) => !keep.includes(id));
      const stmts = [
        ...gone.map((id) => env.DB.prepare('delete from learning_path_steps where id = ?1').bind(id)),
        ...steps.map((s, i) => (keep[i]
          ? env.DB.prepare('update learning_path_steps set position = ?2, kind = ?3, title = ?4, ref_id = ?5, url = ?6, body = ?7 where id = ?1')
          : env.DB.prepare('insert into learning_path_steps (id, position, kind, title, ref_id, url, body, path_id) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)'))
          .bind(ids[i], i + 1, s.kind, s.title, s.ref_id, s.url, s.body, ...(keep[i] ? [] : [params.id]))),
        env.DB.prepare('update learning_paths set updated_at = ?2 where id = ?1').bind(params.id, nowIso()),
        auditStatement(env, actor.id, 'learning_paths', `Changed the steps of “${path.title}” (${steps.length})`, { kind: 'learning_path', target: params.id, after: { steps: steps.length } }),
      ];
      await env.DB.batch(stmts);
      // A path whose steps changed may now be finished, or no longer.
      const { results: members } = await env.DB.prepare('select profile_id from learning_path_progress where path_id = ?1').bind(params.id).all();
      for (const m of members) await settleCompletion(env, params.id, m.profile_id);
      return json({ ids });
    },
  },
];
