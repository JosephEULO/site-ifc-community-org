// The blended member banner (profile_banner_blend; BANNER-001). Mounted by `pnpm gen:modules`. The switch is checked
// before each handler runs (moduleGate.js, a missing row reads OFF) and again by requireLevel. Uses the data service only
// through its public door.
//
//   GET  /m/profile-banner-blend/members/:id   what the banner adds: connections (or null) and laurels. Signed in only.
//   GET  /m/profile-banner-blend/settings      the asker's own "Show my connections"
//   PUT  /m/profile-banner-blend/settings      { showConnections: boolean }, their own only; nobody can set another's
import { json, member, nowIso, profileConnections, profileLaurels, readJson, requireLevel, shownProfile } from '../../../cloudflare/data/src/public.js';

const ID = 'profile_banner_blend';
/** As many faces as the widest banner draws. */
export const MAX_FACES = 8;
export const MAX_LAURELS = 12;

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);

/** Whether a member shows their connections: no row means they do. */
async function showsConnections(env, id) {
  return (await env.DB.prepare('select show_connections from profile_banner_blend_settings where profile_id = ?1').bind(id).first())?.show_connections !== 0;
}

async function bannerOf({ env, actor, params }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  if (!(await shownProfile(env, actor, params.id))) return refused('That member isn\'t here.', 404);
  const mine = params.id === actor.id;
  const shown = await showsConnections(env, params.id);
  const [connections, laurels] = await Promise.all([
    // Hidden: nobody else gets even the count, the team included. The member still sees their own, marked as hidden.
    shown || mine ? profileConnections(env, actor, params.id, MAX_FACES) : null,
    profileLaurels(env, actor, params.id, MAX_LAURELS),
  ]);
  return json({ connections, laurels, ...(mine ? { showConnections: shown } : {}) });
}

async function mySettings({ env, actor }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  return json({ showConnections: await showsConnections(env, actor.id) });
}

async function saveMySettings({ env, actor, request }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  let body;
  try { body = await readJson(request); } catch { return refused('That request can\'t be read.'); }
  if (typeof body?.showConnections !== 'boolean') return refused('Choose whether to show your connections.');
  await env.DB.prepare(`insert into profile_banner_blend_settings (profile_id, show_connections, updated_at) values (?1, ?2, ?3)
    on conflict (profile_id) do update set show_connections = excluded.show_connections, updated_at = excluded.updated_at`)
    .bind(actor.id, body.showConnections ? 1 : 0, nowIso()).run();
  return json({ showConnections: body.showConnections });
}

export const routes = [
  { method: 'GET', path: '/m/profile-banner-blend/members/:id', module: ID, allow: member, handler: bannerOf },
  { method: 'GET', path: '/m/profile-banner-blend/settings', module: ID, allow: member, handler: mySettings },
  { method: 'PUT', path: '/m/profile-banner-blend/settings', module: ID, allow: member, handler: saveMySettings },
];
