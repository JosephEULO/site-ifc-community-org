// Photos on a member's profile (profile_photos; PHOTOS-001). Mounted by `pnpm gen:modules`. The switch is checked before
// each handler runs (moduleGate.js, a missing row reads OFF) and again by requireLevel. Uses the data service only through
// its public door; who sees which photo is decided there (src/modules/profilePhotos.js), with the media service.
//
//   GET    /m/profile-photos/members/:id        a member's photos, as this person may see them. Visitors may ask.
//   POST   /m/profile-photos/photos             { path, collection, description, visibleTo }: an uploaded file of their own
//   PUT    /m/profile-photos/photos/:id         { collection?, description?, visibleTo? }: their own only
//   PUT    /m/profile-photos/order              { ids }: all of their own photos, in the new order
//   DELETE /m/profile-photos/photos/:id         removes it for good, files too. The member, or the Super Admin (audited)
//   POST   /m/profile-photos/photos/:id/report  { reason, note }: somebody else's photo, once
//   GET    /m/profile-photos/reports            open reports by photo, oldest first. Moderators
//   POST   /m/profile-photos/photos/:id/review  { action: 'hide' | 'keep' }: closes its open reports (audited). Moderators
import {
  anyone, auditStatement, deletePhotoFiles, json, member, moderator, nowIso, photoFileStored, photoSeenBy, photosSeenBy, readJson, requireLevel,
} from '../../../cloudflare/data/src/public.js';

const ID = 'profile_photos';
/** Photos on one profile. Free storage first: 40 photos of at most 2560 pixels, and their originals. */
export const MAX_PHOTOS = 40;
export const MAX_DESCRIPTION = 300;
export const MAX_NOTE = 500;
export const COLLECTIONS = ['headshots', 'stills', 'on_set'];
export const VISIBLE_TO = ['everyone', 'members', 'me'];
export const REASONS = ['spam', 'harassment', 'hate', 'sexual', 'violence', 'privacy', 'copyright', 'other'];

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const NOT_HERE = () => refused('That photo isn\'t here.', 404);
const chars = (s) => [...s].length;
/** One line of plain text: no control characters, no doubled spaces. */
const tidy = (s) => s.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/ {2,}/g, ' ').trim();

/** Every handler: the switch and level first, and a body that can be read. */
const guarded = (fn, { body = false } = {}) => async (c) => {
  const no = await requireLevel(c.env, c.actor, ID);
  if (no) return no;
  if (!body) return fn(c);
  let d;
  try { d = await readJson(c.request); } catch { return refused('That request can\'t be read.'); }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return refused('That request can\'t be read.');
  return fn(c, d);
};

/** A photo as the app gets it. Who can see it, and whether it is hidden, are for its member and the team. */
const photoOut = (p, inside) => ({
  id: p.id, path: p.path, collection: p.collection, description: p.description, createdAt: p.created_at,
  ...(inside ? { visibleTo: p.visible_to, hidden: Boolean(p.hidden_at) } : {}),
});
const isTeam = (actor) => actor.signedIn && (actor.role === 'moderator' || actor.role === 'super_admin');

const listOf = guarded(async ({ env, actor, params }) => {
  const mine = actor.signedIn && actor.id === params.id;
  const photos = await photosSeenBy(env, actor, params.id);
  return json({ mine, limit: MAX_PHOTOS, photos: photos.map((p) => photoOut(p, mine || isTeam(actor))) });
});

/** The problem with what someone typed or picked, or null. Only the parts that were sent. */
function problemIn(d) {
  if ('collection' in d && !COLLECTIONS.includes(d.collection)) return 'Choose a collection for the photo.';
  if ('visibleTo' in d && !VISIBLE_TO.includes(d.visibleTo)) return 'Choose who can see the photo.';
  if ('description' in d && typeof d.description !== 'string') return 'That description can\'t be used.';
  if ('description' in d && chars(tidy(d.description)) > MAX_DESCRIPTION) return `Keep the description under ${MAX_DESCRIPTION} characters.`;
  return null;
}

const mineById = (env, actor, id) => env.DB.prepare('select * from profile_photos where id = ?1 and profile_id = ?2').bind(id, actor.id).first();

const add = guarded(async ({ env, actor }, d) => {
  const problem = problemIn({ collection: undefined, visibleTo: undefined, description: '', ...d });
  if (problem) return refused(problem);
  // The uploader names files {member}/{file}.webp; anything else isn't theirs, or isn't a JPG, PNG or WebP photo.
  const m = typeof d.path === 'string' ? /^([0-9a-f-]{36})\/[A-Za-z0-9_-]{8,64}\.webp$/.exec(d.path) : null;
  if (!m || m[1] !== actor.id) return refused('Add a photo you uploaded: a JPG, PNG or WebP picture.');
  if (await env.DB.prepare('select 1 from profile_photos where path = ?1').bind(d.path).first()) return refused('That photo is already on your profile.');
  if (!(await photoFileStored(env, d.path))) return refused('That photo didn\'t arrive. Try adding it again.');
  const id = crypto.randomUUID();
  // The limit is part of the insert, so two adds at once can't both take the last place.
  const r = await env.DB.prepare(`insert into profile_photos (id, profile_id, path, collection, description, visible_to, position, created_at, updated_at)
    select ?1, ?2, ?3, ?4, ?5, ?6, (select coalesce(max(position), -1) + 1 from profile_photos where profile_id = ?2), ?7, ?7
    where (select count(*) from profile_photos where profile_id = ?2) < ?8`)
    .bind(id, actor.id, d.path, d.collection, tidy(d.description ?? ''), d.visibleTo, nowIso(), MAX_PHOTOS).run();
  if (!r.meta.changes) {
    await deletePhotoFiles(env, d.path).catch(() => null); // no place for it, so its files don't stay behind
    return refused(`Your profile holds up to ${MAX_PHOTOS} photos. Remove one to add another.`);
  }
  return json(photoOut(await mineById(env, actor, id), true), 201);
}, { body: true });

const change = guarded(async ({ env, actor, params }, d) => {
  const problem = problemIn(d);
  if (problem) return refused(problem);
  const p = await mineById(env, actor, params.id);
  if (!p) return NOT_HERE();
  await env.DB.prepare('update profile_photos set collection = ?3, description = ?4, visible_to = ?5, updated_at = ?6 where id = ?1 and profile_id = ?2')
    .bind(p.id, actor.id, d.collection ?? p.collection, 'description' in d ? tidy(d.description) : p.description, d.visibleTo ?? p.visible_to, nowIso()).run();
  return json(photoOut(await mineById(env, actor, p.id), true));
}, { body: true });

const reorder = guarded(async ({ env, actor }, d) => {
  const ids = Array.isArray(d.ids) ? d.ids : [];
  const { results } = await env.DB.prepare('select id from profile_photos where profile_id = ?1').bind(actor.id).all();
  const own = new Set(results.map((r) => r.id));
  if (ids.length !== own.size || new Set(ids).size !== ids.length || !ids.every((id) => own.has(id))) {
    return refused('Your photos changed since you opened this. Open your profile again and put them in order.', 409);
  }
  if (ids.length) await env.DB.batch(ids.map((id, i) => env.DB.prepare('update profile_photos set position = ?3 where id = ?1 and profile_id = ?2').bind(id, actor.id, i)));
  return json({ ids });
}, { body: true });

const remove = guarded(async ({ env, actor, params }) => {
  const p = await env.DB.prepare('select ph.*, pr.display_name as owner_name from profile_photos ph join profiles pr on pr.id = ph.profile_id where ph.id = ?1').bind(params.id).first();
  const mine = p?.profile_id === actor.id;
  if (!p || !(mine || (actor.role === 'super_admin' && !actor.viewAs))) return NOT_HERE();
  // The files first: if the storage refuses, the photo stays listed and can be removed again, and nothing is called gone.
  try { await deletePhotoFiles(env, p.path); } catch (e) {
    console.error('profile photo files:', e?.message ?? e);
    return refused('The photo couldn\'t be removed just now. Try again.', 502);
  }
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare("update profile_photo_reports set status = 'removed', resolved_at = ?2, resolved_by = ?3 where photo_id = ?1 and status = 'open'").bind(p.id, at, actor.id),
    env.DB.prepare('delete from profile_photos where id = ?1').bind(p.id),
    ...(mine ? [] : [auditStatement(env, actor.id, 'member', `Removed a photo from ${p.owner_name}'s profile`, { kind: 'member', target: p.profile_id })]),
  ]);
  return json({ ok: true });
});

const report = guarded(async ({ env, actor, params }, d) => {
  if (!REASONS.includes(d.reason)) return refused('Pick a reason.');
  const note = typeof d.note === 'string' ? tidy(d.note) : '';
  if (chars(note) > MAX_NOTE) return refused(`Keep the note under ${MAX_NOTE} characters.`);
  if (d.reason === 'other' && !note) return refused('Say what\'s wrong, in a few words.');
  const p = await photoSeenBy(env, actor, params.id);
  if (!p) return NOT_HERE();
  if (p.profile_id === actor.id) return refused('That\'s your own photo. You can remove it.');
  if (p.reported_by_me) return refused('You already reported this photo.');
  await env.DB.prepare(`insert into profile_photo_reports (id, photo_id, owner_id, reporter_id, reason, note, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7)
    on conflict (photo_id, reporter_id) do nothing`).bind(crypto.randomUUID(), p.id, p.profile_id, actor.id, d.reason, note, nowIso()).run();
  return json({ ok: true });
}, { body: true });

const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

/** Reporters are never named, as in the other queues. */
const queue = guarded(async ({ env }) => {
  const { results } = await env.DB.prepare(`select r.reason, r.note, r.created_at, p.id, p.path, p.description, p.collection, p.hidden_at, p.profile_id, o.handle, o.display_name, o.avatar
    from profile_photo_reports r join profile_photos p on p.id = r.photo_id join profiles o on o.id = p.profile_id
    where r.status = 'open' order by r.created_at, r.id limit 500`).all();
  const items = new Map();
  for (const r of results) {
    if (!items.has(r.id)) {
      items.set(r.id, {
        id: r.id, path: r.path, description: r.description, collection: r.collection, hidden: Boolean(r.hidden_at), firstReportedAt: r.created_at,
        owner: { id: r.profile_id, handle: r.handle, displayName: r.display_name, avatar: parse(r.avatar) }, reports: [],
      });
    }
    items.get(r.id).reports.push({ reason: r.reason, note: r.note });
  }
  return json({ items: [...items.values()] });
});

const review = guarded(async ({ env, actor, params }, d) => {
  if (d.action !== 'hide' && d.action !== 'keep') return refused('Choose whether to hide the photo or leave it up.');
  const p = await env.DB.prepare(`select ph.id, ph.profile_id, pr.display_name as owner_name, (ph.hidden_at is not null
    or exists (select 1 from profile_photo_reports r where r.photo_id = ph.id)) as known from profile_photos ph join profiles pr on pr.id = ph.profile_id where ph.id = ?1`).bind(params.id).first();
  // Moderators judge photos that were reported (now or before) or hidden, not any photo of anyone's.
  if (!p?.known) return NOT_HERE();
  if (p.profile_id === actor.id && actor.role !== 'super_admin') return refused('Another moderator has to look at a photo of yours.');
  const at = nowIso();
  await env.DB.batch([
    env.DB.prepare('update profile_photos set hidden_at = ?2 where id = ?1').bind(p.id, d.action === 'hide' ? at : null),
    env.DB.prepare("update profile_photo_reports set status = ?2, resolved_at = ?3, resolved_by = ?4 where photo_id = ?1 and status = 'open'").bind(p.id, d.action === 'hide' ? 'actioned' : 'dismissed', at, actor.id),
    auditStatement(env, actor.id, 'content', d.action === 'hide' ? `Hid a photo on ${p.owner_name}'s profile` : `Left a photo up on ${p.owner_name}'s profile`, { kind: 'member', target: p.profile_id }),
  ]);
  return json({ ok: true });
}, { body: true });

export const routes = [
  { method: 'GET', path: '/m/profile-photos/members/:id', module: ID, allow: anyone, handler: listOf },
  { method: 'POST', path: '/m/profile-photos/photos', module: ID, allow: member, handler: add },
  { method: 'PUT', path: '/m/profile-photos/order', module: ID, allow: member, handler: reorder },
  { method: 'PUT', path: '/m/profile-photos/photos/:id', module: ID, allow: member, handler: change },
  { method: 'DELETE', path: '/m/profile-photos/photos/:id', module: ID, allow: member, handler: remove },
  { method: 'POST', path: '/m/profile-photos/photos/:id/report', module: ID, allow: member, handler: report },
  { method: 'GET', path: '/m/profile-photos/reports', module: ID, allow: moderator, handler: queue },
  { method: 'POST', path: '/m/profile-photos/photos/:id/review', module: ID, allow: moderator, handler: review },
];
