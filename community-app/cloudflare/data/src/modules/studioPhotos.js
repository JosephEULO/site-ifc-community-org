// The site's own photos (Home, Lounge, Discover and the page headers), which a Super Admin replaces with "Change photo"
// (src/features/studio/kit.tsx). A replacement is a row of site_images, slot "studio:<id>"; no row means the photo built
// into the app. Everyone sees them, signed in or not, so the list is open; only the Super Admin changes one.
//   GET  /site/photos       { photos: { <id>: picture } }, only the replaced ones
//   POST /site/photos/:id   { picture }, or null for the built-in photo again
import { anyone, superAdmin } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { pictureProblem } from '../rules/profile.js';

const ID = /^[a-z0-9-]{1,40}$/;
const PLACE = /^studio_[a-z0-9-]{1,40}$/;
const SLOT = 'studio:';
const refused = (message) => json({ error: 'refused', errors: [message] }, 400);
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

/** Where the photo's file is uploaded, {member}/picture/site/studio_<id>/banner/{file}: the same rule as _shared/media.ts. */
export const isStudioPhotoPlace = (owner) => PLACE.test(owner);

async function list({ env }) {
  const { results } = await env.DB.prepare(`select slot, picture from site_images where slot like '${SLOT}%' and picture is not null order by slot`).all();
  const photos = results.map((r) => [r.slot.slice(SLOT.length), parse(r.picture)]).filter(([id, picture]) => ID.test(id) && picture);
  return json({ photos: Object.fromEntries(photos) });
}

async function save({ env, actor, params, request }) {
  const id = params.id;
  if (!ID.test(id)) return refused('That picture can’t be changed.');
  const d = await readJson(request);
  const next = d?.picture ?? null;
  const problem = pictureProblem(next);
  if (problem) return refused(problem);
  // Only a file uploaded for this very photo: a member's own picture can go at any time, with their account.
  if (next && !String(next.path ?? '').startsWith(`site/studio_${id}/banner/`)) return refused('That picture can’t be used.');
  const slot = SLOT + id;
  const before = parse((await env.DB.prepare('select picture from site_images where slot = ?1').bind(slot).first())?.picture);
  const same = before && next ? ['path', 'focusX', 'focusY', 'zoom'].every((k) => before[k] === next[k]) : before === next;
  if (!same) {
    await env.DB.batch([
      next
        ? env.DB.prepare(`insert into site_images (slot, picture, updated_by, updated_at) values (?1, ?2, ?3, ?4)
            on conflict (slot) do update set picture = excluded.picture, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
          .bind(slot, JSON.stringify(next), actor.id, nowIso())
        : env.DB.prepare('delete from site_images where slot = ?1').bind(slot),
      auditStatement(env, actor.id, 'site', `${next ? 'Changed' : 'Reset'} the site photo "${id}"`, { kind: 'site_photo', target: id, before, after: next }),
    ]);
  }
  return json({ id, picture: next });
}

export const studioPhotoRoutes = [
  { method: 'GET', path: '/site/photos', module: 'media', allow: anyone, handler: list },
  { method: 'POST', path: '/site/photos/:id', module: 'media', allow: superAdmin, handler: save },
];
