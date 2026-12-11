// Front site settings (SQL files 70 and 71): anyone reads, only the Super Admin changes.
import { anyone, superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';

const SECTIONS = ['about', 'how', 'lab', 'events', 'community', 'preview', 'join'];

async function read({ env }) {
  const row = await env.DB.prepare("select sections, hero from front_site_settings where key = 'front-site'").first();
  return json(
    { sections: JSON.parse(row?.sections ?? '{}'), hero: JSON.parse(row?.hero ?? '{}') },
    200,
    { 'Cache-Control': 'public, max-age=60' } // the front site reads this on every visit; a minute of cache saves requests
  );
}

async function write({ env, request, actor }) {
  const b = await readJson(request);
  const sections = {};
  for (const [k, v] of Object.entries(b.sections ?? {})) {
    if (!SECTIONS.includes(k) || typeof v !== 'boolean') return json({ error: 'invalid', field: 'sections.' + k }, 400);
    sections[k] = v;
  }
  // The hero's detailed checks (file 71's front_site_hero_problem) move here in Phase 1; Phase 0 only keeps it an object.
  const hero = b.hero ?? {};
  if (typeof hero !== 'object' || Array.isArray(hero) || hero === null) return json({ error: 'invalid', field: 'hero' }, 400);
  await env.DB.batch([
    env.DB.prepare(`update front_site_settings set sections = ?1, hero = ?2, updated_at = ?3, updated_by = ?4 where key = 'front-site'`)
      .bind(JSON.stringify(sections), JSON.stringify(hero), nowIso(), actor.id),
    env.DB.prepare(`insert into audit_log (actor_id, area, action, detail) values (?1, 'front_site', 'update', ?2)`)
      .bind(actor.id, JSON.stringify({ sections: Object.keys(sections) })),
  ]);
  return json({ ok: true });
}

export const frontSiteRoutes = [
  { method: 'GET', path: '/front-site-settings', module: 'front_site', allow: anyone, handler: read },
  { method: 'PUT', path: '/admin/front-site-settings', module: 'front_site', allow: superAdmin, handler: write },
];
