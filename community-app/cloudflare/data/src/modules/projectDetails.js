// Project details (Joey, Nov 28, 2026: "Allow an Image and banner upload, and a video embed link on the Create a Project
// workflow", then "Add all of them"): an image for project cards, a banner for the project page, a YouTube or Vimeo
// link, logline and synopsis, timeline, pay type, a lookbook or pitch deck PDF, budget range, production company, a
// crowdfunding or website link and target festivals. All optional, behind the project_details switch, which starts OFF
// (migrations/0023_project_details.sql; a missing row is off too). Switch off: none of it is read or saved, and the
// project list on the site keeps its old source.
//
// While the switch is on the site also reads its project list from here (/project-previews), so a project created on
// the live site shows on the Projects page and its own page; before, the list came from the app's preview store only.
import { superAdmin, anyone } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { btrim, chars } from '../rules/profile.js';
import { viewerOf } from '../posts.js';
import { auditStatement } from '../audit.js';
import { playerSite } from './media.js';
import { run, refuse, parse, projectCtx, projectSql } from './projects.js';
import { gateOpen } from '../modules.js';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const text = (x) => (typeof x === 'string' ? btrim(x) : x == null ? '' : null);

/** The project_details switch: on only when its row says so (a missing row is off). */
export async function projectDetailsOn(env) {
  return (await env.DB.prepare("select enabled from community_modules where id = 'project_details'").first())?.enabled === 1
    && (await gateOpen(env, 'project_details'));
}

export const PAY_TYPES = ['paid', 'deferred', 'sweat_equity'];
export const BUDGETS = ['micro', 'low', 'mid'];
const MAX_FESTIVALS = 8;

/** An image the media Worker stored for a post upload: {owner}/{file id}.{type}, in the uploader's own folder. */
const imagePath = (p) => typeof p === 'string' && /^[0-9a-f-]{36}\/[A-Za-z0-9_-]{8,64}\.(webp|png|jpg|jpeg)$/.test(p);
/** A lookbook the media Worker stored: project-files/{owner}/{file id}.pdf. */
export const lookbookPath = (p) => typeof p === 'string' && /^[0-9a-f-]{36}\/[A-Za-z0-9_-]{8,64}\.pdf$/.test(p);
/** A real https address, no spaces, no sign-in part, up to 300 characters. */
function httpsUrl(s) {
  if (chars(s) > 300 || /\s/.test(s)) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.');
  } catch { return false; }
}
const realMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m) && Number(m.slice(0, 4)) >= 2000 && Number(m.slice(0, 4)) <= 2100;

const EMPTY = {
  image_path: null, banner_path: null, video_url: '', logline: '', synopsis: '', shoot_month: '', timeline: '', pay_type: '',
  budget_range: '', lookbook_path: null, lookbook_name: '', production_company: '', website_url: '', festivals: '[]',
};

/** One row as the site reads it. */
export const detailsOut = (r) => ({
  image: r.image_path ?? null, banner: r.banner_path ?? null, videoUrl: r.video_url, logline: r.logline, synopsis: r.synopsis,
  shootMonth: r.shoot_month, timeline: r.timeline, payType: r.pay_type, budgetRange: r.budget_range,
  lookbook: r.lookbook_path ? { path: r.lookbook_path, name: r.lookbook_name } : null,
  productionCompany: r.production_company, websiteUrl: r.website_url, festivals: parse(r.festivals) ?? [],
});

/**
 * The details a create or save asks for, checked. Answers null when the save leaves them as they are (no details sent).
 * Sent with the switch off: refused if anything is filled in, otherwise left as they are. Files must be the saver's
 * own uploads, or already on this project (a team edit keeps the owner's).
 */
export async function detailsToSave(env, v, d, projectId) {
  if (!has(d, 'details')) return null;
  const x = d.details ?? {};
  if (typeof x !== 'object' || Array.isArray(x)) refuse('Those project details can\'t be used.');
  const before = projectId ? await env.DB.prepare('select * from project_details where project_id = ?1').bind(projectId).first() : null;
  if (!(await projectDetailsOn(env))) {
    const filled = Object.values(x).some((val) => (Array.isArray(val) ? val.length : val != null && val !== ''));
    if (filled) refuse('Project details are switched off right now.');
    return null;
  }
  const fields = {};
  const str = (k, max, words) => {
    const s = text(x[k]);
    if (s === null) refuse(`Check the ${words}.`);
    if (chars(s) > max) refuse(`Keep the ${words} to ${max} characters.`);
    return s;
  };
  const kept = (col, p) => before && before[col] === p;
  const file = (k, col, ok, words) => {
    const p = x[k] ?? null;
    if (p === null || p === '') return null;
    if (!ok(p)) refuse(`That ${words} can't be used.`);
    if (!kept(col, p) && !p.startsWith(`${v.id}/`)) refuse(`That ${words} isn't yours.`);
    return p;
  };
  fields.image_path = file('image', 'image_path', imagePath, 'image');
  fields.banner_path = file('banner', 'banner_path', imagePath, 'banner');
  const video = str('videoUrl', 300, 'video link');
  if (video && !['YouTube', 'Vimeo'].includes(playerSite(video))) refuse('Paste a YouTube or Vimeo link for the video.');
  fields.video_url = video;
  fields.logline = str('logline', 200, 'logline');
  fields.synopsis = str('synopsis', 2000, 'synopsis');
  fields.timeline = str('timeline', 80, 'timeline');
  const month = str('shootMonth', 7, 'shoot month');
  if (month && !realMonth(month)) refuse('Choose a real month for the shoot.');
  fields.shoot_month = month;
  const pay = str('payType', 20, 'pay type');
  if (pay && !PAY_TYPES.includes(pay)) refuse('Choose paid, deferred or sweat equity.');
  fields.pay_type = pay;
  const budget = str('budgetRange', 10, 'budget range');
  if (budget && !BUDGETS.includes(budget)) refuse('Choose micro, low or mid for the budget.');
  fields.budget_range = budget;
  const look = x.lookbook && typeof x.lookbook === 'object' ? x.lookbook : null;
  fields.lookbook_path = null;
  if (look) {
    const p = look.path ?? null;
    if (p !== null && p !== '') {
      if (!lookbookPath(p)) refuse('That lookbook can\'t be used.');
      if (!kept('lookbook_path', p) && !p.startsWith(`${v.id}/`)) refuse('That lookbook isn\'t yours.');
      fields.lookbook_path = p;
    }
  }
  const lookName = look ? text(look.name) : '';
  if (lookName === null || chars(lookName) > 120) refuse('Keep the lookbook\'s file name to 120 characters.');
  fields.lookbook_name = fields.lookbook_path ? lookName : '';
  fields.production_company = str('productionCompany', 80, 'production company');
  const site = str('websiteUrl', 300, 'website link');
  if (site && !httpsUrl(site)) refuse('Use a full https:// address for the website or crowdfunding link.');
  fields.website_url = site;
  const fest = x.festivals ?? [];
  if (!Array.isArray(fest)) refuse('List the target festivals one by one.');
  const list = [...new Set(fest.map((f) => text(f)).filter((f) => f))];
  if (fest.some((f) => text(f) === null)) refuse('List the target festivals one by one.');
  if (list.length > MAX_FESTIVALS) refuse(`List up to ${MAX_FESTIVALS} target festivals.`);
  if (list.some((f) => chars(f) > 80)) refuse('Keep each festival name to 80 characters.');
  fields.festivals = JSON.stringify(list);
  return { ...EMPTY, ...fields };
}

/** The statement that writes a project's details (one row per project). */
export const detailsStatement = (env, projectId, f) => env.DB.prepare(`insert into project_details (project_id, image_path, banner_path, video_url, logline,
    synopsis, shoot_month, timeline, pay_type, budget_range, lookbook_path, lookbook_name, production_company, website_url, festivals, updated_at)
    values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
  on conflict (project_id) do update set image_path = excluded.image_path, banner_path = excluded.banner_path, video_url = excluded.video_url,
    logline = excluded.logline, synopsis = excluded.synopsis, shoot_month = excluded.shoot_month, timeline = excluded.timeline,
    pay_type = excluded.pay_type, budget_range = excluded.budget_range, lookbook_path = excluded.lookbook_path, lookbook_name = excluded.lookbook_name,
    production_company = excluded.production_company, website_url = excluded.website_url, festivals = excluded.festivals, updated_at = excluded.updated_at`)
  .bind(projectId, f.image_path, f.banner_path, f.video_url, f.logline, f.synopsis, f.shoot_month, f.timeline, f.pay_type, f.budget_range,
    f.lookbook_path, f.lookbook_name, f.production_company, f.website_url, f.festivals, nowIso());

/** Whether the reader may see a project, by the projects read rules (switch, trash, Space, demo, reports). */
export async function canSeeProject(env, v, id) {
  const ctx = await projectCtx(env, v);
  return Boolean(await env.DB.prepare(`select 1 from projects p where p.id = ?2 and ${projectSql(v, ctx)}`).bind(v.id, id).first());
}

/** A project file (image, banner or lookbook): whoever may see one of the projects it is on, while the switch is on. */
export async function canReadProjectFile(env, v, column, path) {
  if (!['image_path', 'banner_path', 'lookbook_path'].includes(column)) return false;
  if (!(await projectDetailsOn(env))) return false; // switch first: no extra lookups while it is off
  const { results } = await env.DB.prepare(`select project_id from project_details where ${column} = ?1`).bind(path).all();
  if (!results.length) return false;
  for (const r of results) if (await canSeeProject(env, v, r.project_id)) return true;
  return false;
}

/** May this member upload a lookbook? Their own folder, signed in, an active account, while the switch is on. */
export async function canUploadLookbook(env, v, path) {
  if (!v.signedIn || v.gone || !lookbookPath(path) || !path.startsWith(`${v.id}/`)) return false;
  if (!(await env.DB.prepare('select 1 from profiles where id = ?1 and deleted_at is null and trashed_at is null').bind(v.id).first())) return false;
  return projectDetailsOn(env);
}

// The project list ----------------------------------------------------------------------------------------------------

const KIND = { project: 'Project', challenge: 'Challenge' };
const STILL = (title) => ({ from: '#2a2118', to: '#0b0b0d', alt: title });
const COLOUR = /^#[0-9a-f]{3,8}$/i;
const PICTURE = /^(\/(?!\/)[A-Za-z0-9._~/-]+|https:\/\/[^\s"'<>]+)$/;

/** A project's stored still, shaped as the site's MockStill. The database keeps the older { url } shape (the demo
 *  projects' pictures), which the site does not read, so its picture moves to src over the usual gradient. */
export function stillOut(raw, title) {
  const s = parse(raw);
  const base = STILL(title);
  if (!s || typeof s !== 'object' || Array.isArray(s)) return base;
  const out = {
    from: typeof s.from === 'string' && COLOUR.test(s.from) ? s.from : base.from,
    to: typeof s.to === 'string' && COLOUR.test(s.to) ? s.to : base.to,
    alt: typeof s.alt === 'string' && s.alt.trim() ? s.alt : base.alt,
  };
  if (Number.isFinite(s.angle)) out.angle = s.angle;
  const src = [s.src, s.url].find((u) => typeof u === 'string' && PICTURE.test(u));
  if (src) out.src = src;
  for (const k of ['focusX', 'focusY', 'zoom']) if (Number.isFinite(s[k])) out[k] = s[k];
  return out;
}

/** Projects and challenges the reader may see, shaped as the site's ProjectPreview, with their details. Null while the
 *  switch is off (the site then keeps its old list). */
async function projectPreviews({ env, actor }) {
  const v = await viewerOf(env, actor);
  if (!(await projectDetailsOn(env))) return json(null);
  const ctx = await projectCtx(env, v);
  const { results } = await env.DB.prepare(`select p.id, p.title, p.kind, p.stage, p.summary, p.looking_for, p.still, p.owner_id, p.deadline, p.space_id,
      p.status, p.description, p.is_demo, d.project_id as has_details, d.image_path, d.banner_path, d.video_url, d.logline, d.synopsis, d.shoot_month,
      d.timeline, d.pay_type, d.budget_range, d.lookbook_path, d.lookbook_name, d.production_company, d.website_url, d.festivals
    from projects p left join project_details d on d.project_id = p.id
    where ${projectSql(v, ctx)} order by p.created_at desc limit 500`).bind(v.id).all();
  return json(results.map((p) => ({
    id: p.id, title: p.title, kind: KIND[p.kind] ?? 'Project', stage: p.stage, summary: p.summary, lookingFor: parse(p.looking_for) ?? [],
    still: stillOut(p.still, p.title), ownerId: p.owner_id ?? '',
    ...(p.deadline ? { deadline: p.deadline } : {}), ...(p.space_id ? { spaceId: p.space_id } : {}),
    ...(p.status === 'closed' ? { status: 'closed' } : {}), ...(p.description ? { description: p.description } : {}),
    ...(p.is_demo === 1 ? { isDemo: true } : {}),
    ...(p.has_details ? { details: detailsOut(p) } : {}),
  })));
}

// Where "Sweat equity" links to ------------------------------------------------------------------------------------

async function readSettings({ env }) {
  const r = await env.DB.prepare('select sweat_equity_url from project_settings where id = 1').first();
  return json({ sweatEquityUrl: r?.sweat_equity_url ?? '' });
}

async function saveSettings({ env, actor, request }) {
  const v = await viewerOf(env, actor);
  const { sweatEquityUrl } = await readJson(request);
  const url = text(sweatEquityUrl);
  if (url === null || (url && !httpsUrl(url))) refuse('Use a full https:// address for the Sweat Equity Agreement.');
  const before = (await env.DB.prepare('select sweat_equity_url from project_settings where id = 1').first())?.sweat_equity_url ?? '';
  if (url === before) return json({ sweatEquityUrl: url });
  await env.DB.batch([
    env.DB.prepare(`insert into project_settings (id, sweat_equity_url, updated_at, updated_by) values (1, ?1, ?2, ?3)
      on conflict (id) do update set sweat_equity_url = excluded.sweat_equity_url, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .bind(url, nowIso(), v.id),
    auditStatement(env, v.id, 'project', 'Changed the Sweat Equity Agreement link', { kind: 'project_settings', target: 'sweat_equity_url', before: { url: before }, after: { url } }),
  ]);
  return json({ sweatEquityUrl: url });
}

const wrap = (fn) => (ctx) => run(() => fn(ctx));

export const projectDetailRoutes = [
  { method: 'GET', path: '/project-previews', module: 'projects', allow: anyone, handler: wrap(projectPreviews) },
  { method: 'GET', path: '/project-settings', module: 'projects', allow: anyone, handler: wrap(readSettings) },
  { method: 'POST', path: '/project-settings', module: 'projects', allow: superAdmin, handler: wrap(saveSettings) },
];

