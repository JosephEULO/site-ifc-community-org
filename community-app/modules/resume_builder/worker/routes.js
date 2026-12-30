// Résumé builder (resume_builder; TALENT-001; docs/collective-plus/modules/13-resume-builder). Mounted by `pnpm gen:modules`.
// Every route names this module and its access rule; the switch and its parent (members) are checked before the handler
// runs (moduleGate.js: a missing row reads OFF). Uses the data service only through its public door.
//
// One click builds a one-page résumé from what is already on the profile (credits, special skills, skills, equipment,
// the profile picture as the headshot), plus training the member adds here. Two layouts (actor, crew), US Letter or A4.
//
//   GET  /m/resume-builder/me                     your choices, the résumé and its printable page (Talent, Creator, Studio)
//   PUT  /m/resume-builder/me                     save your choices
//   POST /m/resume-builder/me/share               { on }: start or stop a share link
//   GET  /m/resume-builder/me/resume?paper=&lang= your résumé as a printable page (HTML)
//   GET  /m/resume-builder/shared/:token?paper=&lang=  a shared résumé, for anyone with the link
//
// No contact details show unless the member typed them here; the location only when they tick it. A shared link stops
// working when they stop sharing, when their level no longer includes the résumé, and while their account is hidden,
// removed, deleted or hibernated. Nothing here is a staff action, so nothing goes to the Audit log.
import { anyone, json, member, nowIso, readJson, requireLevel } from '../../../cloudflare/data/src/public.js';
import { DEFAULT_SECTIONS, LAYOUTS, PAPERS, SECTIONS, renderResume, resumeOf, wordsFor } from './render.js';

const ID = 'resume_builder';
const BASE = '/m/resume-builder';
const MAX_TRAINING = 15;

const refused = (message, status = 400) => json({ error: 'refused', errors: [message] }, status);
const parse = (s, fallback) => { try { return typeof s === 'string' ? JSON.parse(s) : s ?? fallback; } catch { return fallback; } };
const clean = (s, max) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const switchOn = async (env, id) => (await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first())?.enabled === 1;
const langOf = (q) => (['en', 'es', 'fr', 'pt'].includes(q) ? q : 'en');
const paperOf = (q, saved) => (typeof q === 'string' && Object.hasOwn(PAPERS, q) ? q : saved);

/** The member's settings, or the defaults for their first résumé (nothing private). */
async function settingsOf(env, profileId) {
  const r = await env.DB.prepare('select * from resume_settings where profile_id = ?1').bind(profileId).first();
  if (!r) return { layout: 'actor', sections: DEFAULT_SECTIONS.actor, training: [], contact_email: '', contact_phone: '', website: '', show_location: false, show_headshot: true, paper: 'letter', share_token: null };
  return { ...r, sections: parse(r.sections, []), training: parse(r.training, []), show_location: r.show_location === 1, show_headshot: r.show_headshot === 1 };
}

/** The profile the résumé is built from, when it may be shown: not deleted, removed, AI or hibernated. */
async function profileOf(env, id, { hiddenToo = false } = {}) {
  const p = await env.DB.prepare(`select p.id, p.display_name, p.pronouns, p.title, p.location, p.avatar, p.portfolio, p.skills, p.trashed_at, p.deleted_at, p.is_ai, p.is_demo,
      (select ms.state from member_status ms where ms.profile_id = p.id) as status,
      (select a.hibernated_at from member_activity a where a.profile_id = p.id) as hibernated_at
    from profiles p where p.id = ?1`).bind(id).first();
  if (!p || p.deleted_at) return null;
  if (!hiddenToo) {
    if (p.trashed_at || p.is_ai === 1 || p.status === 'hibernated') return null;
    if (p.hibernated_at && (await switchOn(env, 'account_hibernation'))) return null;
    if (p.is_demo === 1 && !(await switchOn(env, 'demo_content'))) return null;
  }
  return { ...p, avatar: parse(p.avatar, null), portfolio: parse(p.portfolio, {}), skills: parse(p.skills, []) };
}

const shareUrl = (request, token) => (token ? `${new URL(request.url).origin}${BASE}/shared/${token}` : null);
const page = (html, status = 200) => new Response(html, {
  status,
  headers: {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'private, no-store',
    'x-robots-tag': 'noindex',
    'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; img-src https:; style-src 'unsafe-inline'; frame-ancestors *",
  },
});
const settingsOut = (s) => ({
  layout: s.layout, sections: s.sections, training: s.training, contact_email: s.contact_email, contact_phone: s.contact_phone,
  website: s.website, show_location: s.show_location, show_headshot: s.show_headshot, paper: s.paper, sharing: Boolean(s.share_token),
});

async function build(env, profile, s, paper, lang) {
  const words = wordsFor(lang);
  const resume = resumeOf(profile, s, words);
  return { resume, html: renderResume(resume, { paper, lang, words }) };
}

/** GET /me: your choices, the résumé built from your profile now, its page and your share link. */
async function mine({ env, actor, request }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const q = new URL(request.url).searchParams;
  const profile = await profileOf(env, actor.id, { hiddenToo: true });
  if (!profile) return refused('Your profile isn’t available.', 404);
  const s = await settingsOf(env, actor.id);
  const { resume, html } = await build(env, profile, s, paperOf(q.get('paper'), s.paper), langOf(q.get('lang')));
  return json({ settings: settingsOut(s), resume, html, share_url: shareUrl(request, s.share_token), sections: SECTIONS });
}

/** Checks what the member sent. */
function cleanSettings(b) {
  const problems = [];
  const layout = LAYOUTS.includes(b?.layout) ? b.layout : null;
  if (!layout) problems.push('Choose the actor or the crew layout.');
  const sections = Array.isArray(b?.sections) ? [...new Set(b.sections.filter((x) => SECTIONS.includes(x)))] : null;
  if (!sections) problems.push('Choose what to show.');
  const training = Array.isArray(b?.training) ? b.training : [];
  if (training.length > MAX_TRAINING) problems.push(`Up to ${MAX_TRAINING} lines of training.`);
  const tidyTraining = training.slice(0, MAX_TRAINING).map((t) => ({ what: clean(t?.what, 120), where: clean(t?.where, 120), year: clean(t?.year, 20) })).filter((t) => t.what || t.where);
  if (tidyTraining.some((t) => !t.what)) problems.push('Say what each training was (a class, a degree, a workshop).');
  const email = clean(b?.contact_email, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push('That email address doesn’t look right.');
  const phone = clean(b?.contact_phone, 40);
  if (phone && !/^[+()0-9 .-]{5,40}$/.test(phone)) problems.push('Use digits, spaces and + ( ) - in the phone number.');
  const website = clean(b?.website, 300);
  if (website && !/^https:\/\/[^\s<>"']+$/.test(website)) problems.push('Websites start with https://.');
  const paper = typeof b?.paper === 'string' && Object.hasOwn(PAPERS, b.paper) ? b.paper : 'letter';
  if (problems.length) return { problems };
  return { s: { layout, sections, training: tidyTraining, contact_email: email, contact_phone: phone, website, show_location: Boolean(b?.show_location), show_headshot: b?.show_headshot !== false, paper } };
}

/** PUT /me: save your choices. */
async function save({ env, actor, request }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  if (actor.viewAs) return refused('You’re viewing the site as someone else. Stop viewing as to change your own résumé.', 403);
  const out = cleanSettings(await readJson(request));
  if (out.problems) return json({ error: 'refused', errors: out.problems }, 400);
  const s = out.s;
  await env.DB.prepare(`insert into resume_settings (profile_id, layout, sections, training, contact_email, contact_phone, website, show_location, show_headshot, paper, updated_at)
    values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
    on conflict (profile_id) do update set layout = ?2, sections = ?3, training = ?4, contact_email = ?5, contact_phone = ?6, website = ?7,
      show_location = ?8, show_headshot = ?9, paper = ?10, updated_at = ?11`)
    .bind(actor.id, s.layout, JSON.stringify(s.sections), JSON.stringify(s.training), s.contact_email, s.contact_phone, s.website,
      s.show_location ? 1 : 0, s.show_headshot ? 1 : 0, s.paper, nowIso()).run();
  return mine({ env, actor, request });
}

/** POST /me/share { on }: a new link each time it is turned on; off makes the old one stop working at once. */
async function share({ env, actor, request }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  if (actor.viewAs) return refused('You’re viewing the site as someone else. Stop viewing as to share your own résumé.', 403);
  const b = await readJson(request);
  const token = b?.on ? [...crypto.getRandomValues(new Uint8Array(24))].map((x) => x.toString(16).padStart(2, '0')).join('') : null;
  await env.DB.batch([
    env.DB.prepare('insert into resume_settings (profile_id, sections) values (?1, ?2) on conflict (profile_id) do nothing').bind(actor.id, JSON.stringify(DEFAULT_SECTIONS.actor)),
    env.DB.prepare('update resume_settings set share_token = ?2, updated_at = ?3 where profile_id = ?1').bind(actor.id, token, nowIso()),
  ]);
  return json({ share_url: shareUrl(request, token) });
}

/** GET /me/resume: your résumé as its printable page. */
async function myPage({ env, actor, request }) {
  const no = await requireLevel(env, actor, ID);
  if (no) return no;
  const q = new URL(request.url).searchParams;
  const profile = await profileOf(env, actor.id, { hiddenToo: true });
  if (!profile) return refused('Your profile isn’t available.', 404);
  const s = await settingsOf(env, actor.id);
  return page((await build(env, profile, s, paperOf(q.get('paper'), s.paper), langOf(q.get('lang')))).html);
}

const NOT_SHARED = (lang) => page(`<!doctype html><html lang="${lang}"><meta charset="utf-8"><title>Résumé</title><p>${{ en: 'This résumé isn’t shared.', es: 'Este currículum no está compartido.', fr: 'Ce CV n’est pas partagé.', pt: 'Este currículo não está compartilhado.' }[lang]}</p></html>`, 404);

/** GET /shared/:token: anyone with the link, while the member shares it and may still use the résumé builder. */
async function shared({ env, request, params }) {
  const q = new URL(request.url).searchParams;
  const lang = langOf(q.get('lang'));
  if (typeof params.token !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(params.token)) return NOT_SHARED(lang);
  const row = await env.DB.prepare('select p.id, p.platform_role from resume_settings r join profiles p on p.id = r.profile_id where r.share_token = ?1').bind(params.token).first();
  if (!row) return NOT_SHARED(lang);
  // The owner's own level, as if they were asking: the switch, its parent and the level in force.
  if (await requireLevel(env, { signedIn: true, id: row.id, role: row.platform_role }, ID)) return NOT_SHARED(lang);
  const profile = await profileOf(env, row.id);
  if (!profile) return NOT_SHARED(lang);
  const s = await settingsOf(env, row.id);
  return page((await build(env, profile, s, paperOf(q.get('paper'), s.paper), lang)).html);
}

export const routes = [
  { method: 'GET', path: `${BASE}/me`, module: ID, allow: member, handler: mine },
  { method: 'PUT', path: `${BASE}/me`, module: ID, allow: member, handler: save },
  { method: 'POST', path: `${BASE}/me/share`, module: ID, allow: member, handler: share },
  { method: 'GET', path: `${BASE}/me/resume`, module: ID, allow: member, handler: myPage },
  { method: 'GET', path: `${BASE}/shared/:token`, module: ID, allow: anyone, handler: shared },
];
