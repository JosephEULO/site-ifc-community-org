// Film Resources' data-service routes (FRES-001), mounted by `pnpm gen:modules`. Members list things for other filmmakers;
// the team (a Moderator or the Super Admin) approves each one before anyone else sees it, and an edit by its member goes
// back for approval. The team may change, archive and restore any listing; only the Super Admin deletes one for good.
import { auditStatement, json, member, moderator, nowIso, placeText, readJson, requireLevel, superAdmin } from '../../../cloudflare/data/src/public.js';

const ID = 'film_resources';
export const KINDS = ['location', 'gear', 'studio', 'festival', 'film_office', 'grant', 'class', 'meetup', 'deal'];
const REACH = ['city', 'state', 'everyone'];
const MOST_WAITING = 10;
const chars = (s) => [...s].length;
const isTeam = (a) => a.role === 'moderator' || a.role === 'super_admin';
const refuse = (errors, status = 400) => json({ error: errors[0], errors }, status);
const today = () => nowIso().slice(0, 10);
const cityOf = (text) => String(text ?? '').split(',')[0].trim().toLowerCase();

/** "Newark, NJ" as { city, region }; a place outside the US keeps its city and an empty region. */
function placeOf(text) {
  const p = placeText(text);
  if (!p || p.online) return { city: '', region: '' };
  return { city: cityOf(p.region ? p.city : text), region: p.region };
}

/** The listing a form sends, cleaned, with everything wrong with it in plain words. */
export function cleanListing(d) {
  const text = (k) => (typeof d?.[k] === 'string' ? d[k].trim() : '');
  const x = { kind: text('kind'), title: text('title').replace(/\s+/g, ' '), details: text('details'), price: text('price'), link: text('link'), reach: text('reach') || 'city', place: text('place').replace(/\s+/g, ' '), deadline: text('deadline') };
  const problems = [];
  if (!KINDS.includes(x.kind)) problems.push('Pick what you’re listing.');
  if (chars(x.title) < 2 || chars(x.title) > 120) problems.push('Give it a name of 2 to 120 characters.');
  if (chars(x.details) > 1500) problems.push('Keep the details to 1,500 characters.');
  if (chars(x.price) > 80) problems.push('Keep the price to 80 characters.');
  if (x.link && (chars(x.link) > 500 || !/^https:\/\/[^\s"'<>]+\.[^\s"'<>]+$/i.test(x.link))) problems.push('A link starts with https://');
  if (!REACH.includes(x.reach)) problems.push('Pick who it’s for.');
  if (x.deadline && (!/^\d{4}-\d{2}-\d{2}$/.test(x.deadline) || Number.isNaN(Date.parse(x.deadline)) || new Date(x.deadline).toISOString().slice(0, 10) !== x.deadline)) problems.push('Pick a real date for the deadline.');
  if (chars(x.place) > 120) problems.push('Keep the place to 120 characters.');
  // A street address (it starts with a number) stays private between the two people.
  else if (/^\d/.test(x.place)) problems.push('Give the city, not the street address. Share the address yourself, once you’ve agreed.');
  let at = { city: '', region: '' };
  if (x.reach === 'everyone') x.place = '';
  else {
    at = placeOf(x.place);
    if (x.reach === 'city' && !at.city) problems.push('Give the city, like Newark, NJ.');
    if (x.reach === 'state' && !at.region) problems.push('Give the US state, like New Jersey.');
    if (x.reach === 'state') at = { city: '', region: at.region };
  }
  return { listing: { ...x, ...at }, problems };
}

const SELECT = `select r.*, p.handle as owner_handle, p.display_name as owner_name from film_resources r left join profiles p on p.id = r.owner_id`;
const card = (r, actor) => ({
  id: r.id, kind: r.kind, title: r.title, details: r.details, price: r.price, link: r.link, reach: r.reach, place: r.place, deadline: r.deadline, status: r.status,
  owner: r.owner_id ? { id: r.owner_id, handle: r.owner_handle, name: r.owner_name } : null, mine: r.owner_id === actor.id, near: r.near ?? 0,
});

/** 2: the reader's city, 1: their state, 0: neither. From the place on their own profile, never a device. */
const nearness = (here, r) => {
  if (r.reach === 'everyone' || r.region !== here.region) return 0;
  if (r.reach === 'city' && here.city && r.city === here.city) return 2;
  return here.region ? 1 : 0;
};

const guarded = (handler) => async (c) => (await requireLevel(c.env, c.actor, ID)) ?? handler(c);

/** Approved, not past its deadline, and its member (when it has one) still here. */
async function shown(env, actor) {
  const here = placeOf((await env.DB.prepare('select location from profiles where id = ?1').bind(actor.id).first())?.location);
  const { results } = await env.DB.prepare(`${SELECT} where r.status = 'approved' and (r.deadline = '' or r.deadline >= ?1)
    and (r.owner_id is null or (p.deleted_at is null and p.trashed_at is null)) order by r.created_at desc limit 1000`).bind(today()).all();
  return results.map((r) => ({ ...r, near: nearness(here, r) }))
    .sort((a, b) => b.near - a.near || (a.deadline || '9999').localeCompare(b.deadline || '9999') || b.created_at.localeCompare(a.created_at));
}

async function list({ env, actor, url }) {
  const near = url.searchParams.get('near') === '1';
  const all = await shown(env, actor);
  return json(all.filter((r) => !near || r.near > 0 || r.reach === 'everyone').map((r) => card(r, actor)));
}

async function mine({ env, actor }) {
  const { results } = await env.DB.prepare(`${SELECT} where r.owner_id = ?1 and r.status <> 'archived' order by r.created_at desc`).bind(actor.id).all();
  return json(results.map((r) => card(r, actor)));
}

/** The team's list: everything waiting, then what was declined or archived, to restore. */
async function team({ env, actor }) {
  const { results } = await env.DB.prepare(`${SELECT} where r.status <> 'approved' order by (r.status = 'pending') desc, r.updated_at desc limit 200`).all();
  return json(results.map((r) => card(r, actor)));
}

const load = (env, id) => env.DB.prepare('select * from film_resources where id = ?1').bind(id).first();
const audit = (env, actor, summary, id) => auditStatement(env, actor.id, 'site', summary, { kind: ID, target: id });

async function add({ env, actor, request }) {
  const d = await readJson(request);
  const { listing: x, problems } = cleanListing(d);
  if (problems.length) return refuse(problems);
  const forEveryone = isTeam(actor) && d.fromTeam === true;
  if (!isTeam(actor)) {
    const { n } = await env.DB.prepare("select count(*) as n from film_resources where owner_id = ?1 and status = 'pending'").bind(actor.id).first();
    if (n >= MOST_WAITING) return refuse([`You have ${MOST_WAITING} listings waiting. The team will get to them soon.`], 409);
  }
  const id = crypto.randomUUID(); const now = nowIso();
  await env.DB.batch([
    env.DB.prepare(`insert into film_resources (id, kind, title, details, price, link, reach, place, city, region, deadline, status, owner_id, decided_by, created_at, updated_at)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?15)`)
      .bind(id, x.kind, x.title, x.details, x.price, x.link, x.reach, x.place, x.city, x.region, x.deadline, isTeam(actor) ? 'approved' : 'pending', forEveryone ? null : actor.id, isTeam(actor) ? actor.id : null, now),
    audit(env, actor, `Added ${x.title} to Film Resources`, id),
  ]);
  return json({ id, status: isTeam(actor) ? 'approved' : 'pending' });
}

async function edit({ env, actor, params, request }) {
  const r = await load(env, params.id);
  if (!r || (r.owner_id !== actor.id && !isTeam(actor))) return refuse(['That listing isn’t here any more.'], 404);
  if (r.status === 'archived' && !isTeam(actor)) return refuse(['That listing isn’t here any more.'], 404);
  const { listing: x, problems } = cleanListing(await readJson(request));
  if (problems.length) return refuse(problems);
  // What members see is always what the team approved: a member's own change waits again.
  const status = isTeam(actor) ? r.status : 'pending';
  await env.DB.batch([
    env.DB.prepare(`update film_resources set kind = ?2, title = ?3, details = ?4, price = ?5, link = ?6, reach = ?7, place = ?8, city = ?9, region = ?10, deadline = ?11, status = ?12, updated_at = ?13 where id = ?1`)
      .bind(r.id, x.kind, x.title, x.details, x.price, x.link, x.reach, x.place, x.city, x.region, x.deadline, status, nowIso()),
    audit(env, actor, `Changed ${x.title} in Film Resources`, r.id),
  ]);
  return json({ id: r.id, status });
}

/** POST /m/film-resources/:id/status { status }: the team sets any status; a member may archive their own. */
async function setStatus({ env, actor, params, request }) {
  const { status } = await readJson(request);
  const r = await load(env, params.id);
  if (!r || (r.owner_id !== actor.id && !isTeam(actor))) return refuse(['That listing isn’t here any more.'], 404);
  if (!(isTeam(actor) ? ['approved', 'declined', 'archived'] : ['archived']).includes(status)) return refuse(['That can’t be done here.']);
  const word = { approved: 'Approved', declined: 'Declined', archived: 'Archived' }[status];
  await env.DB.batch([
    env.DB.prepare('update film_resources set status = ?2, decided_by = case when ?4 = 1 then ?3 else decided_by end, updated_at = ?5 where id = ?1').bind(r.id, status, actor.id, isTeam(actor) ? 1 : 0, nowIso()),
    audit(env, actor, `${word} ${r.title} in Film Resources`, r.id),
  ]);
  return json({ id: r.id, status });
}

async function remove({ env, actor, params }) {
  const r = await load(env, params.id);
  if (!r) return refuse(['That listing isn’t here any more.'], 404);
  await env.DB.batch([env.DB.prepare('delete from film_resources where id = ?1').bind(r.id), audit(env, actor, `Deleted ${r.title} from Film Resources`, r.id)]);
  return json({ id: r.id });
}

const B = '/m/film-resources';
export const routes = [
  { method: 'GET', path: B, module: ID, allow: member, handler: guarded(list) },
  { method: 'GET', path: `${B}/mine`, module: ID, allow: member, handler: guarded(mine) },
  { method: 'GET', path: `${B}/team`, module: ID, allow: moderator, handler: guarded(team) },
  { method: 'POST', path: B, module: ID, allow: member, handler: guarded(add) },
  { method: 'POST', path: `${B}/:id`, module: ID, allow: member, handler: guarded(edit) },
  { method: 'POST', path: `${B}/:id/status`, module: ID, allow: member, handler: guarded(setStatus) },
  { method: 'POST', path: `${B}/:id/delete`, module: ID, allow: superAdmin, handler: guarded(remove) },
];
