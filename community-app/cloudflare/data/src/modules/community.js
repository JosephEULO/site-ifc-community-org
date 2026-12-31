// Search, tags, saved posts, Actors & Crew, polls and questions, discussions and Discovery: piece 6 of moving the app
// to Cloudflare (the resource library is in resources.js; event RSVPs and registration live with the events routes).
// Each route stands in for the Supabase function, row rule or trigger named next to it
// (20261113120000_community_features.sql, 20261117152000_module_switches.sql and later changes), with the same words.
import { hideHibernatedSql } from './hibernation.js';
import { anyone, member, ownsOrSuperAdmin, superAdminPasses } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement, othersContentAudit } from '../audit.js';
import { notifyStatements } from '../notify.js';
import { moduleOn } from '../modules.js';
import { rolesOf } from '../profiles.js';
import { Problems, btrim, chars } from '../rules/profile.js';
import { detectLang } from '../rules/content.js';
import { viewerOf, canModerateSpace, looksAfterSpace, readablePostSql, readablePosts, seePost, hydratePosts, byIds } from '../posts.js';
import { chapterWriteRefusal } from './chapters.js';
import { tierMeets, ruleAllows } from './collectivePlus.js';
import { placeText } from './overview.js';
import { unionAgreed, unionConsent, unionConsentStatements } from './privacyCare.js';

export const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
export const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
export const refuse = (message) => { throw new Problems([message]); };
export const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
export const parse = (s) => { if (s == null) return null; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return null; } };
/** Postgres left(text, n): the first n characters. */
export const left = (s, n) => [...String(s ?? '')].slice(0, n).join('');
const NOT_HERE = "You can't do that here.";

// The rules behind the functions ------------------------------------------------------------------------------

export const TIERS = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];
export const tierRank = (t) => TIERS.indexOf(t);

/** private.effective_tier, without paid plans (none for a year): an active grant, else the profile's tier. */
async function effectiveTierOf(env, id, profileTier, viewAs = null) {
  if (!id) return 'community';
  if (viewAs) return viewAs; // Super Admin "View as" a member level (Joey, Nov 28)
  const g = await env.DB.prepare('select tier, ends_at from tier_grants where profile_id = ?1').bind(id).first();
  if (g && (!g.ends_at || g.ends_at > nowIso())) return g.tier;
  return profileTier ?? 'community';
}
export const effectiveTier = (env, v) => (v.signedIn ? effectiveTierOf(env, v.id, v.tier, v.viewAs) : Promise.resolve('community'));

/** private.module_access_for: 'full', 'view' or 'locked' for a module, for anyone ({ id, role, tier } or null). */
async function accessOf(env, who, module) {
  if (who?.id && who.role === 'super_admin') return 'full';
  const rule = parse((await env.DB.prepare('select rule from module_access where module_id = ?1').bind(module).first())?.rule);
  if (!rule) return 'full';
  const tier = who?.id ? await effectiveTierOf(env, who.id, who.tier, who.viewAs) : 'community';
  const allowed = await ruleAllows(env, who?.viewAs ? null : who?.id ?? null, tier, rule);
  if (allowed) return 'full';
  return rule.below === 'view' ? 'view' : 'locked';
}
export const moduleAccessFor = (env, v, module) => accessOf(env, v.signedIn ? { id: v.id, role: v.role, tier: v.tier, viewAs: v.viewAs } : null, module);

/** private.meets_tier */
export async function meetsTier(env, v, needed) {
  if (!needed || v.superAdmin) return true;
  return tierMeets(env, v.viewAs ? null : v.id, await effectiveTier(env, v), needed);
}

/** private.module_open: the switch is on, or the person is a moderator or the Super Admin. */
export const moduleOpen = async (env, v, module) => v.staff || (await moduleOn(env, module));

const MODULE_OFF = {
  talent: 'Actors & Crew is switched off right now.',
  resources: 'The resource library is switched off right now.',
  polls: 'Polls and questions are switched off right now.',
};
/** private.module_insert_guard: nothing new goes into a switched-off feature, except from moderators. */
export async function guardModule(env, v, module) {
  if (!(await moduleOpen(env, v, module))) refuse(MODULE_OFF[module] ?? 'This part of the site is switched off right now.');
}

/** private.can_see_space, with the trash and demo rules on spaces, as SQL over a space alias (?1 is the reader). */
const spaceSeenSql = (v, s = 's') => `(${s}.trashed_at is null and (coalesce(${s}.is_demo, 0) = 0 or ${v.demo ? 1 : 0} = 1)
  and (${s}.visibility <> 'private' or ${v.superAdmin ? 1 : 0} = 1 or exists (select 1 from space_members sm where sm.space_id = ${s}.id and sm.profile_id = ?1)))`;

async function canSeeSpace(env, v, spaceId) {
  if (!isId(spaceId)) return false;
  return Boolean(await env.DB.prepare(`select 1 from spaces s where s.id = ?2 and ${spaceSeenSql(v)}`).bind(v.id, spaceId).first());
}

/** private.can_participate_in_space */
async function canParticipate(env, v, spaceId) {
  if (!v.signedIn) return false;
  const space = await env.DB.prepare('select id, visibility, min_tier from spaces where id = ?1 and trashed_at is null').bind(spaceId).first();
  if (!space) return false;
  const isMember = Boolean(await env.DB.prepare('select 1 from space_members where space_id = ?1 and profile_id = ?2').bind(space.id, v.id).first());
  if (space.visibility === 'private' || space.visibility === 'application') return isMember || looksAfterSpace(v, space.id);
  return isMember || (await meetsTier(env, v, space.min_tier));
}

/** The comment read rules (trashed comments and their authors hidden, hidden ones only for the post's moderators). */
const commentSeenSql = (v, spaceId, c = 'c') => `${c}.trashed_at is null
  and not exists (select 1 from profiles ca where ca.id = ${c}.author_id and ca.trashed_at is not null)
  and (${c}.hidden_at is null or ${canModerateSpace(v, spaceId) ? 1 : 0} = 1)`;

// Search and tags ---------------------------------------------------------------------------------------------

const likeEscape = (s) => String(s).replace(/[\\%_]/g, (m) => '\\' + m);
const lexemes = (s) => String(s ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** websearch_to_tsquery('simple', term), read as clauses that must all hold; each clause is one or more alternatives
 *  ("or"), and an alternative is a list of words that must all be there (or, with a leading "-", none of them). */
function webQuery(term) {
  const clauses = [];
  let joinNext = false;
  for (const m of term.matchAll(/(-?)"([^"]*)"|(\S+)/g)) {
    let raw = m[2] !== undefined ? m[2] : m[3];
    let neg = m[1] === '-';
    if (m[3] !== undefined && /^or$/i.test(m[3]) && clauses.length) { joinNext = true; continue; }
    if (m[3] !== undefined && raw.startsWith('-')) { neg = true; raw = raw.slice(1); }
    const words = lexemes(raw);
    if (!words.length) continue;
    const alt = { words, neg };
    if (joinNext) clauses.at(-1).push(alt); else clauses.push([alt]);
    joinNext = false;
  }
  const positive = [...new Set(clauses.flatMap((c) => c.filter((a) => !a.neg).flatMap((a) => a.words)))];
  return {
    positive,
    matches(text) {
      if (!positive.length) return false;
      const tokens = new Set(lexemes(text));
      return clauses.every((c) => c.some((a) => (a.neg ? a.words.every((w) => !tokens.has(w)) : a.words.every((w) => tokens.has(w)))));
    },
    rank(text) { const t = lexemes(text); return t.filter((w) => positive.includes(w)).length; },
  };
}

/** A prefilter for the full-text match: any of the query's words, or the plain phrase in `phraseCol`. */
function prefilter(cols, phraseCol, q, start) {
  const binds = q.positive.slice(0, 20).map((w) => `%${likeEscape(w)}%`);
  const ors = binds.map((_, i) => `(${cols}) like ?${start + i} escape '\\'`);
  ors.push(`${phraseCol} like ?${start + binds.length} escape '\\'`);
  return { sql: `(${ors.join(' or ')})`, binds };
}

/** public.search: posts, members, Spaces, events, projects, resources and tags, each with the reader's own read rules
 *  (the function ran with the caller's rights, so each part is what the caller could read). */
async function search({ env, actor, url }) {
  const v = await viewerOf(env, actor);
  const term = left(btrim(url.searchParams.get('q') ?? ''), 120);
  const result = { query: term };
  if (chars(term) < 2) return json(result);
  const lim = Math.min(Math.max(Number(url.searchParams.get('max')) || 8, 1), 30);
  const q = webQuery(term);
  const like = `%${likeEscape(term)}%`;
  const now = nowIso();

  // Posts the reader may see, hidden ones left out.
  {
    const pf = prefilter("coalesce(p.title, '') || ' ' || p.body", 'p.body', q, 2);
    const rows = await readablePosts(env, v, `p.hidden_at is null and ${pf.sql}`, [...pf.binds, like], 'order by p.created_at desc limit 1000', { ownRooms: true });
    const hits = rows.map((p) => {
      const text = `${p.title ?? ''} ${p.body}`;
      const ts = q.matches(text);
      return { p, ts, keep: ts || String(p.body).toLowerCase().includes(term.toLowerCase()), rank: ts ? q.rank(text) : 0 };
    }).filter((h) => h.keep);
    hits.sort((a, b) => b.rank - a.rank || (a.p.created_at < b.p.created_at ? 1 : a.p.created_at > b.p.created_at ? -1 : 0));
    result.posts = hits.slice(0, lim).map(({ p }) => ({ id: p.id, kind: p.kind, title: p.title, body: left(p.body, 200), spaceId: p.space_id, authorId: p.author_id, createdAt: p.created_at }));
  }
  if (v.signedIn) {
    const awake = await hideHibernatedSql(env, actor, 'profiles');
    const { results } = await env.DB.prepare(`select id, handle, display_name, avatar from profiles
      where deleted_at is null and (trashed_at is null or id = ?1) and (coalesce(is_demo, 0) = 0 or ?2 = 1)${awake}
        and (display_name like ?3 escape '\\' or handle like ?3 escape '\\')
      order by (display_name like ?4) desc, display_name collate nocase limit ?5`).bind(v.id, v.demo ? 1 : 0, like, `${term}%`, lim).all();
    result.members = results.map((p) => ({ id: p.id, handle: p.handle, displayName: p.display_name, avatar: parse(p.avatar) }));
  }
  {
    const { results } = await env.DB.prepare(`select s.id, s.slug, s.name, s.tagline from spaces s
      where ${spaceSeenSql(v)} and (s.name like ?2 escape '\\' or s.tagline like ?2 escape '\\') order by s.name collate nocase limit ?3`).bind(v.id, like, lim).all();
    result.spaces = results.map((s) => ({ id: s.id, slug: s.slug, name: s.name, tagline: s.tagline }));
  }
  if (v.signedIn) result.events = await searchEvents(env, v, q, term, like, lim, now);
  if (v.signedIn) result.projects = await searchProjects(env, v, q, term, like, lim);
  if (v.signedIn) result.resources = await searchResources(env, v, like, lim);
  {
    const tagLike = `${term.replace(/^#+/, '')}%`;
    const { results } = await env.DB.prepare(`select pt.tag as tag, count(*) as uses from post_tags pt join posts p on p.id = pt.post_id
      join profiles a on a.id = p.author_id left join spaces s on s.id = p.space_id
      where ${readablePostSql(v, { ownRooms: true })} and pt.tag like ?2 group by pt.tag order by 2 desc, 1 limit ?3`).bind(v.id, tagLike, lim).all();
    result.tags = results.map((t) => ({ tag: t.tag, uses: Number(t.uses) }));
  }
  return json(result);
}

/** The events part of public.search, with the events read rules copied from Supabase: the Events switch and tier,
 *  the Space's visibility and Events tab, trash, demo content, approval, and the Challenges switch for challenge events. */
async function searchEvents(env, v, q, term, like, lim, now) {
  if (!(await moduleOpen(env, v, 'events')) || (await moduleAccessFor(env, v, 'events')) === 'locked') return [];
  const staff = v.staff ? 1 : 0;
  const challengesOn = ((await env.DB.prepare("select enabled from community_modules where id = 'challenges'").first())?.enabled ?? 0) === 1;
  const mods = 'select space_id from space_moderators where profile_id = ?1';
  const pf = prefilter("e.title || ' ' || e.summary || ' ' || e.location", 'e.title', q, 2);
  const { results } = await env.DB.prepare(`select e.id, e.title, e.kind, e.starts_at, e.location, e.summary from events e left join spaces s on s.id = e.space_id
    where e.trashed_at is null and (e.space_id is null or s.trashed_at is null) and (coalesce(e.is_demo, 0) = 0 or ${v.demo ? 1 : 0} = 1)
      and (e.space_id is null or ((s.id is null or s.visibility <> 'private' or ${v.superAdmin ? 1 : 0} = 1
            or exists (select 1 from space_members sm where sm.space_id = e.space_id and sm.profile_id = ?1))
        and (coalesce((select sm.enabled from space_modules sm where sm.space_id = e.space_id and sm.module_id = 'events'), 1) = 1
          or ${staff} = 1 or e.space_id in (${mods}) or e.created_by = ?1)))
      and (e.approval = 'approved' or e.created_by = ?1 or ${staff} = 1 or e.space_id in (${mods}))
      and (${challengesOn || v.superAdmin ? 1 : 0} = 1 or not exists (select 1 from challenges c where e.id in (c.kickoff_event_id, c.screening_event_id)))
      and ${pf.sql}
    limit 2000`).bind(v.id, ...pf.binds, like).all();
  const t = Date.parse(now);
  const phrase = term.toLowerCase();
  const ahead = (e) => Number(Date.parse(e.starts_at) >= t);
  return results
    .filter((e) => q.matches(`${e.title} ${e.summary} ${e.location}`) || String(e.title).toLowerCase().includes(phrase))
    .sort((a, b) => ahead(b) - ahead(a) || Math.abs(Date.parse(a.starts_at) - t) - Math.abs(Date.parse(b.starts_at) - t))
    .slice(0, lim)
    .map((e) => ({ id: e.id, title: e.title, kind: e.kind, startsAt: e.starts_at, location: e.location }));
}

/** The projects part of public.search, with the projects read rules: the Projects switch and tier, the Space's
 *  visibility, trash, demo content, and hidden or reported projects only for their owner and the team. */
async function searchProjects(env, v, q, term, like, lim) {
  if ((await moduleAccessFor(env, v, 'projects')) === 'locked') return [];
  const projectsOpen = await moduleOpen(env, v, 'projects');
  const pf = prefilter("pr.title || ' ' || pr.summary", 'pr.title', q, 2);
  const { results } = await env.DB.prepare(`select pr.id, pr.title, pr.kind, pr.summary, pr.created_at from projects pr left join spaces s on s.id = pr.space_id
    where pr.trashed_at is null and (pr.space_id is null or s.trashed_at is null) and (coalesce(pr.is_demo, 0) = 0 or ${v.demo ? 1 : 0} = 1)
      and (pr.space_id is null or s.id is null or s.visibility <> 'private' or ${v.superAdmin ? 1 : 0} = 1
        or exists (select 1 from space_members sm where sm.space_id = pr.space_id and sm.profile_id = ?1))
      and ((pr.hidden_at is null and not exists (select 1 from project_reports r where r.project_id = pr.id and r.status = 'open'))
        or pr.owner_id = ?1 or ${v.staff ? 1 : 0} = 1)
      and (pr.kind <> 'project' or ${projectsOpen ? 1 : 0} = 1)
      and ${pf.sql}
    order by pr.created_at desc limit 2000`).bind(v.id, ...pf.binds, like).all();
  const phrase = term.toLowerCase();
  return results.filter((p) => q.matches(`${p.title} ${p.summary}`) || String(p.title).toLowerCase().includes(phrase))
    .slice(0, lim).map((p) => ({ id: p.id, title: p.title, kind: p.kind, summary: p.summary }));
}

/** The resources part of public.search: titles of resources the reader may list (resources.js has the same rules). */
async function searchResources(env, v, like, lim) {
  if (!(await moduleOpen(env, v, 'resources')) || (await moduleAccessFor(env, v, 'resources')) === 'locked') return [];
  const { results } = await env.DB.prepare(`select r.id, r.title, r.category_id from resources r left join spaces s on s.id = r.space_id
    where r.trashed_at is null and (r.space_id is null or s.id is null or s.trashed_at is not null or s.visibility <> 'private' or ${v.superAdmin ? 1 : 0} = 1
        or exists (select 1 from space_members sm where sm.space_id = r.space_id and sm.profile_id = ?1))
      and (r.title like ?2 escape '\\' or r.description like ?2 escape '\\') order by r.title collate nocase limit ?3`).bind(v.id, like, lim).all();
  return results.map((r) => ({ id: r.id, title: r.title, categoryId: r.category_id }));
}

/** public.popular_tags: tags on posts from the last 30 days that the reader may see. */
async function popularTags({ env, actor, url }) {
  const v = await viewerOf(env, actor);
  const max = Math.min(Math.max(Number(url.searchParams.get('max')) || 12, 1), 30);
  const since = new Date(Date.now() - 30 * 86400e3).toISOString();
  const { results } = await env.DB.prepare(`select pt.tag as tag, count(*) as uses from post_tags pt join posts p on p.id = pt.post_id
    join profiles a on a.id = p.author_id left join spaces s on s.id = p.space_id
    where ${readablePostSql(v, { ownRooms: true })} and p.created_at > ?2 group by pt.tag order by 2 desc, 1 limit ?3`).bind(v.id, since, max).all();
  return json(results.map((t) => ({ tag: t.tag, uses: Number(t.uses) })));
}

// Saved posts --------------------------------------------------------------------------------------------------

/** The "see your own saved posts" row rule: post ids, newest save first. */
async function savedIds({ env, actor }) {
  if (!actor.signedIn) return json([]);
  const { results } = await env.DB.prepare('select post_id from saved_posts where profile_id = ?1 order by created_at desc').bind(actor.id).all();
  return json(results.map((r) => r.post_id));
}

/** Saved posts the reader may still see, as the feed's PostRows, newest save first. */
async function savedPosts({ env, actor }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) return json({ rows: [] });
  const { results } = await env.DB.prepare('select post_id from saved_posts where profile_id = ?1 order by created_at desc').bind(v.id).all();
  const order = results.map((r) => r.post_id);
  const rows = order.length ? await readablePosts(env, v, 'p.id in (select post_id from saved_posts where profile_id = ?1)') : [];
  const byId = new Map(rows.map((p) => [p.id, p]));
  return json({ rows: await hydratePosts(env, v, order.map((id) => byId.get(id)).filter(Boolean)) });
}

/** The "save posts you can see" and "unsave your own" row rules. */
async function setSaved({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    if (!v.signedIn) refuse('Sign in to save posts.');
    const saved = Boolean(d.saved);
    if (saved) {
      if (!isId(d.post) || !(await seePost(env, v, d.post))) refuse('This post isn’t available.');
      await env.DB.prepare('insert into saved_posts (profile_id, post_id, created_at) values (?1, ?2, ?3) on conflict do nothing').bind(v.id, d.post, nowIso()).run();
    } else {
      await env.DB.prepare('delete from saved_posts where profile_id = ?1 and post_id = ?2').bind(v.id, String(d.post ?? '')).run();
    }
    return json(saved);
  });
}

// Actors & Crew ------------------------------------------------------------------------------------------------

/** private.can_be_listed, for a profile row (id, is_ai, trashed_at, deleted_at, platform_role, tier). */
async function listable(env, p) {
  if (!p || p.is_ai === 1 || p.trashed_at || p.deleted_at) return false;
  return (await accessOf(env, { id: p.id, role: p.platform_role, tier: p.tier }, 'talent')) === 'full';
}
const profileForListing = (env, id) => env.DB.prepare('select id, is_ai, trashed_at, deleted_at, platform_role, tier, is_demo from profiles where id = ?1').bind(id).first();

/** private.can_search_talent */
async function canSearchTalent(env, v) {
  if (!v.signedIn) return false;
  if (v.staff) return true;
  return (await moduleAccessFor(env, v, 'talent')) !== 'locked' && (await tierMeets(env, v.viewAs ? null : v.id, await effectiveTier(env, v), 'filmmaker'));
}

/** public.my_talent_access */
async function talentAccess({ env, actor }) {
  const v = await viewerOf(env, actor);
  return json({ canList: v.signedIn && (await listable(env, await profileForListing(env, v.id))), canSearch: await canSearchTalent(env, v) });
}

const listingRow = (r) => (r ? {
  profile_id: r.profile_id, listed: r.listed === 1, headline: r.headline, availability: r.availability, available_from: r.available_from, travel: r.travel,
  skills: parse(r.skills) ?? [], reel_url: r.reel_url, playing_age_min: r.playing_age_min, playing_age_max: r.playing_age_max, union_status: r.union_status,
  experience: r.experience, gear: parse(r.gear) ?? [], day_rate: r.day_rate, updated_at: r.updated_at, lang: r.lang ?? null,
} : null);
/** union_status_consent (PRIV-001): the member's own listing also says whether they agreed. As before while it is off. */
const ownListing = async (env, id, r) => {
  const row = listingRow(r);
  const c = row ? await unionConsent(env, id) : null;
  return c?.ask ? { ...row, union_agreed: c.agreed } : row;
};
/** Whether the form asks before keeping a union status, for a member with or without a listing. */
async function unionAsk({ env, actor }) {
  const v = await viewerOf(env, actor);
  return json(v.signedIn ? await unionConsent(env, v.id) : { ask: false, agreed: false });
}

/** The "see your own listing" row rule (hidden while Actors & Crew is switched off, except for the team). */
async function myListing({ env, actor }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn || !(await moduleOpen(env, v, 'talent'))) return json(null);
  return json(await ownListing(env, v.id, await env.DB.prepare('select * from talent_listings where profile_id = ?1').bind(v.id).first()));
}

const AVAILABILITY = ['open', 'from', 'booked'];
const TRAVEL = ['local', 'regional', 'anywhere', 'remote'];
const UNIONS = ['non_union', 'sag_eligible', 'sag_aftra', 'equity', 'other'];
const EXPERIENCE = ['new', 'some', 'experienced', 'head_of_department'];
/** private.touch_listing: skills and gear trimmed, cut to length and without repeats. */
const tidy = (items, max) => [...new Set((Array.isArray(items) ? items : []).map((s) => btrim(String(s ?? ''))).filter((s) => s !== '').map((s) => left(s, max)))];
const ageOk = (a) => a == null || (Number.isInteger(a) && a >= 1 && a <= 99);

/** The "make your own listing" and "change your own listing" row rules, the touch_listing, set_lang and
 *  clear_translations triggers and the table's checks (in the app's words). The listing as saved. */
async function saveListing({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    if (!v.signedIn) refuse('Sign in first.');
    await guardModule(env, v, 'talent');
    const old = await env.DB.prepare('select * from talent_listings where profile_id = ?1').bind(v.id).first();
    if (!old && !(await listable(env, await profileForListing(env, v.id)))) refuse('An Actors & Crew listing needs Collective+ Talent or above.');
    const headline = String(d.headline ?? '');
    const availability = AVAILABILITY.includes(d.availability) ? d.availability : 'open';
    const from = d.available_from || null;
    const skills = tidy(d.skills, 40);
    const gear = tidy(d.gear, 60);
    const reel = d.reel_url == null || d.reel_url === '' ? null : String(d.reel_url);
    const ageMin = d.playing_age_min ?? null;
    const ageMax = d.playing_age_max ?? null;
    const problems = [];
    if (chars(headline) > 120) problems.push('Keep the headline to 120 characters.');
    if (availability === 'from' && !from) problems.push('Choose the date you’re available from.');
    if (from != null && !/^\d{4}-\d{2}-\d{2}/.test(String(from))) problems.push('Choose the date you’re available from.');
    if (reel !== null && (!/^https:\/\/\S+$/.test(reel) || chars(reel) > 300)) problems.push('Reel links start with https://.');
    if (ageMin != null && ageMax != null && ageMin > ageMax) problems.push('The youngest playing age comes first.');
    if (!ageOk(ageMin) || !ageOk(ageMax)) problems.push('Playing ages run from 1 to 99.');
    if (skills.length > 20 || gear.length > 20) problems.push('Up to 20 skills and 20 pieces of gear.');
    if (chars(d.day_rate ?? '') > 60) problems.push('Keep the day rate to 60 characters.');
    if ((d.travel != null && !TRAVEL.includes(d.travel)) || (d.availability != null && !AVAILABILITY.includes(d.availability))
      || (d.union_status != null && !UNIONS.includes(d.union_status)) || (d.experience != null && !EXPERIENCE.includes(d.experience))) problems.push("That isn't one of the choices.");
    const now = nowIso();
    const union = await unionConsentStatements(env, v.id, d.union_status ?? null, d.union_agreed, now);
    if (union.problem) problems.push(union.problem);
    if (problems.length) throw new Problems([...new Set(problems)]);
    const lang = detectLang(headline);
    const out = [...(union.statements ?? []), env.DB.prepare(`insert into talent_listings (profile_id, listed, headline, availability, available_from, travel, skills, reel_url,
        playing_age_min, playing_age_max, union_status, experience, gear, day_rate, updated_at, lang)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
      on conflict (profile_id) do update set listed = ?2, headline = ?3, availability = ?4, available_from = ?5, travel = ?6, skills = ?7, reel_url = ?8,
        playing_age_min = ?9, playing_age_max = ?10, union_status = ?11, experience = ?12, gear = ?13, day_rate = ?14, updated_at = ?15, lang = ?16`)
      .bind(v.id, d.listed === false ? 0 : 1, headline, availability, from, d.travel ?? 'local', JSON.stringify(skills), reel, ageMin, ageMax,
        d.union_status ?? null, d.experience ?? null, JSON.stringify(gear), String(d.day_rate ?? ''), now, lang)];
    if (old && (old.headline !== headline || (old.lang ?? null) !== lang)) {
      out.push(env.DB.prepare("delete from content_translations where kind = 'listing' and item_id = ?1").bind(v.id));
    }
    await env.DB.batch(out);
    return json(await ownListing(env, v.id, await env.DB.prepare('select * from talent_listings where profile_id = ?1').bind(v.id).first()));
  });
}

/** The "remove your own listing" row rule (nothing to remove while the switch hides it) and clear_translations. */
async function removeListing({ env, actor }) {
  return run(async () => {
    const v = await viewerOf(env, actor);
    if (!v.signedIn) refuse('Sign in first.');
    if (await moduleOpen(env, v, 'talent')) {
      await env.DB.batch([
        env.DB.prepare('delete from talent_listings where profile_id = ?1').bind(v.id),
        ...((await unionConsentStatements(env, v.id, null, false, nowIso())).statements),
        env.DB.prepare("delete from content_translations where kind = 'listing' and item_id = ?1").bind(v.id),
      ]);
    }
    return json(true);
  });
}

/** public.find_talent: listed members on the Actors or Crew side, for Collective+ Creator and up and the team. */
async function findTalent({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    if (!(await moduleOpen(env, v, 'talent'))) refuse('Actors & Crew is switched off right now.');
    const side = d.side;
    if (side !== 'actors' && side !== 'crew') refuse('Choose Actors or Crew.');
    if (!(await canSearchTalent(env, v))) refuse('Searching Actors & Crew needs Collective+ Creator or above.');
    const role = d.role || null;
    const skill = typeof d.skill === 'string' && btrim(d.skill) ? btrim(d.skill) : null;
    const place = typeof d.place === 'string' && btrim(d.place) ? btrim(d.place) : null;
    const soon = new Date(Date.now() + 30 * 86400e3).toISOString().slice(0, 10);
    const { results } = await env.DB.prepare(`select l.*, p.handle, p.display_name, p.avatar, p.location as raw_location, s.show_location,
        p.is_ai, p.trashed_at, p.deleted_at, p.platform_role, p.tier
      from talent_listings l join profiles p on p.id = l.profile_id left join account_settings s on s.profile_id = p.id
      where l.listed = 1 and p.deleted_at is null and p.trashed_at is null and coalesce(p.is_ai, 0) = 0 and (coalesce(p.is_demo, 0) = 0 or ?1 = 1)
        and exists (select 1 from profile_roles pr join roles r on r.id = pr.role_id
          where pr.profile_id = p.id and ((?2 = 'actors') = (r.category_id = 'actor')) and (?3 is null or r.id = ?3))
        and (?4 is null or exists (select 1 from json_each(l.skills) k where k.value like '%' || ?4 || '%')
          or exists (select 1 from json_each(l.gear) k where k.value like '%' || ?4 || '%'))
        and (?5 is null or (coalesce(s.show_location, 1) = 1 and p.location like '%' || ?5 || '%') or l.travel in ('anywhere', 'remote'))
        and (?6 = 0 or l.availability = 'open' or (l.availability = 'from' and l.available_from <= ?7))
      order by (l.availability = 'open') desc, l.updated_at desc`).bind(v.demo ? 1 : 0, side, role, skill, place, d.available_only ? 1 : 0, soon).all();
    const rows = [];
    for (const r of results) {
      if (rows.length >= 60) break;
      if (await listable(env, { ...r, id: r.profile_id })) rows.push(r);
    }
    const roles = await rolesOf(env, rows.map((r) => r.profile_id));
    const actors = side === 'actors';
    // union_status_consent: only the status of members who agreed (null: the switch is off, shown as before).
    const agreed = actors ? await unionAgreed(env, rows.map((r) => r.profile_id)) : null;
    return json(rows.map((r) => ({
      profile_id: r.profile_id, handle: r.handle, display_name: r.display_name, avatar: parse(r.avatar), location: r.show_location === 1 ? r.raw_location : '',
      roles: (roles.get(r.profile_id) ?? []).map((x) => ({ roleId: x.role_id, rank: x.rank, displayLabel: x.display_label })),
      headline: r.headline, availability: r.availability, available_from: r.available_from, travel: r.travel, skills: parse(r.skills) ?? [], reel_url: r.reel_url,
      playing_age_min: actors ? r.playing_age_min : null, playing_age_max: actors ? r.playing_age_max : null, union_status: actors && (!agreed || agreed.has(r.profile_id)) ? r.union_status : null,
      experience: actors ? null : r.experience, gear: actors ? [] : parse(r.gear) ?? [], day_rate: actors ? '' : r.day_rate, updated_at: r.updated_at,
    })));
  });
}

/** public.contact_listing: the contact's id. */
async function contactListing({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    if (!(await canSearchTalent(env, v))) refuse('Contacting Actors & Crew needs Collective+ Creator or above.');
    const to = d.member;
    if (to === v.id) refuse("That's your own listing.");
    const listed = isId(to) && (await env.DB.prepare('select 1 from talent_listings where profile_id = ?1 and listed = 1').bind(to).first());
    if (!listed || !(await listable(env, await profileForListing(env, to)))) refuse("This listing isn't available.");
    const message = btrim(d.message ?? '');
    if (chars(message) < 10) refuse('Write a few words about the project (10 characters or more).');
    const since = new Date(Date.now() - 86400e3).toISOString();
    const sent = await env.DB.prepare('select count(*) as n from talent_contacts where from_id = ?1 and created_at > ?2').bind(v.id, since).first();
    if (sent.n >= 20) refuse("You've sent 20 contact requests today. Try again tomorrow.");
    if (await env.DB.prepare('select 1 from talent_contacts where from_id = ?1 and to_id = ?2 and created_at > ?3').bind(v.id, to, since).first()) {
      refuse('You already contacted this member today.');
    }
    await guardModule(env, v, 'talent');
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare('insert into talent_contacts (id, from_id, to_id, project, message, created_at) values (?1, ?2, ?3, ?4, ?5, ?6)')
        .bind(id, v.id, to, left(btrim(d.project ?? ''), 120), left(message, 1500), nowIso()),
      ...notifyStatements(env, to, 'listing_contact', v.id),
    ]);
    return json(id);
  });
}

/** The "see contacts you sent or got" row rule: contacts to you, newest first, with the sender's card. A sender the
 *  reader can't see (trashed, or a demo person while Demo content is off) leaves the contact out. */
async function myContacts({ env, actor }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn || !(await moduleOpen(env, v, 'talent'))) return json([]);
  const { results } = await env.DB.prepare(`select c.id, c.project, c.message, c.created_at, c.read_at, p.id as sender_id, p.handle, p.display_name, p.avatar, p.is_demo, p.trashed_at
    from talent_contacts c left join profiles p on p.id = c.from_id where c.to_id = ?1 order by c.created_at desc`).bind(v.id).all();
  return json(results.filter((c) => c.sender_id && !c.trashed_at && (c.is_demo !== 1 || v.demo)).map((c) => ({
    id: c.id, project: c.project, message: c.message, created_at: c.created_at, read_at: c.read_at,
    sender: { id: c.sender_id, handle: c.handle, display_name: c.display_name, avatar: parse(c.avatar) },
  })));
}

// Polls and questions ---------------------------------------------------------------------------------------------

/** posts.kind, title and category_id, for a post the reader may see. */
async function postExtra({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  const p = isId(params.id) ? await seePost(env, v, params.id) : null;
  return json({ kind: p?.kind ?? 'post', title: p?.title ?? null, category_id: p?.category_id ?? null });
}

/** public.create_poll */
async function createPoll({ env, actor, params, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const p = isId(params.id) ? await env.DB.prepare('select id, author_id from posts where id = ?1').bind(params.id).first() : null;
    if (!p || !ownsOrSuperAdmin(v, p.author_id)) refuse("Only the post's author can add a poll.");
    if (await env.DB.prepare('select 1 from poll_options where post_id = ?1').bind(p.id).first()) refuse('This post already has a poll.');
    const options = Array.isArray(d.options) ? d.options.map((o) => String(o ?? '')) : [];
    if (options.length < 2 || options.length > 10) refuse('A poll needs 2 to 10 choices.');
    const closesAt = d.closes_at ?? null;
    if (closesAt !== null) {
      const at = Date.parse(closesAt);
      if (Number.isNaN(at) || at < Date.now() + 5 * 60e3 || at > Date.now() + 90 * 86400e3) refuse('A poll can close between 5 minutes and 90 days from now.');
    }
    const labels = options.map((o) => btrim(o));
    const okLabel = (l) => chars(l) >= 1 && chars(l) <= 80;
    // The options went in one by one: the first is checked, then its insert meets the Polls switch, then the rest.
    if (!okLabel(labels[0])) refuse('Each choice needs 1 to 80 characters.');
    await guardModule(env, v, 'polls');
    if (!labels.every(okLabel)) refuse('Each choice needs 1 to 80 characters.');
    await env.DB.batch([
      ...labels.map((label, i) => env.DB.prepare('insert into poll_options (post_id, idx, label) values (?1, ?2, ?3)').bind(p.id, i, label)),
      env.DB.prepare("update posts set kind = 'poll', closes_at = ?2 where id = ?1").bind(p.id, closesAt === null ? null : new Date(Date.parse(closesAt)).toISOString()),
      othersContentAudit(env, v.id, p.author_id, 'content', 'Added a poll to a member\'s post', { kind: 'post', target: p.id, after: { options: labels }, action: 'edit' }),
    ].filter(Boolean));
    return json(null);
  });
}

/** public.vote_in_poll */
async function voteInPoll({ env, actor, params, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    if (!v.signedIn) refuse('Sign in to vote.');
    const p = isId(params.id) ? await seePost(env, v, params.id) : null;
    if (!p || p.kind !== 'poll' || p.hidden_at !== null) refuse("This poll isn't available.");
    if (p.space_id !== null && !(await canParticipate(env, v, p.space_id))) refuse('Join the Space to vote.');
    if (p.closes_at && Date.parse(p.closes_at) < Date.now()) refuse('This poll has closed.');
    const choice = Number(d.choice);
    if (!Number.isInteger(choice) || !(await env.DB.prepare('select 1 from poll_options where post_id = ?1 and idx = ?2').bind(p.id, choice).first())) {
      refuse("That isn't one of the choices.");
    }
    await guardModule(env, v, 'polls');
    // The chapter area rule (Chapters, migration 0029): only while its switch is on and the Space is a chapter's.
    { const no = await chapterWriteRefusal(env, v, p.space_id); if (no) refuse(no); }
    await env.DB.prepare(`insert into poll_votes (post_id, profile_id, idx, created_at) values (?1, ?2, ?3, ?4)
      on conflict (post_id, profile_id) do update set idx = excluded.idx, created_at = excluded.created_at`).bind(p.id, v.id, choice, nowIso()).run();
    return json(null);
  });
}

/** public.poll_results: results show once you've voted, once the poll closes, or to its author. */
async function pollResults({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  const p = isId(params.id) ? await seePost(env, v, params.id) : null;
  if (!p || p.kind !== 'poll') return json(null);
  const mine = v.signedIn ? (await env.DB.prepare('select idx from poll_votes where post_id = ?1 and profile_id = ?2').bind(p.id, v.id).first())?.idx ?? null : null;
  const closed = Boolean(p.closes_at && Date.parse(p.closes_at) < Date.now());
  // The Super Admin sees the counts and results like the author, never who voted for what (secret ballot).
  const showing = mine !== null || ownsOrSuperAdmin(v, p.author_id) || closed;
  const [options, votes] = await Promise.all([
    env.DB.prepare('select idx, label from poll_options where post_id = ?1 order by idx').bind(p.id).all(),
    env.DB.prepare('select idx, count(*) as n from poll_votes where post_id = ?1 group by idx').bind(p.id).all(),
  ]);
  const count = new Map(votes.results.map((r) => [r.idx, Number(r.n)]));
  const total = votes.results.reduce((a, r) => a + Number(r.n), 0);
  return json({
    mine, closesAt: p.closes_at ?? null, closed, showingResults: showing, total: showing ? total : null,
    options: options.results.length ? options.results.map((o) => ({ idx: o.idx, label: o.label, votes: showing ? count.get(o.idx) ?? 0 : null })) : null,
  });
}

/** public.ask_question */
async function askQuestion({ env, actor, params }) {
  return run(async () => {
    // The author, or the Super Admin on anyone's post.
    const res = actor.signedIn && isId(params.id)
      ? await env.DB.prepare("update posts set kind = 'question' where id = ?1 and (author_id = ?2 or ?3 = 1) and kind = 'post'").bind(params.id, actor.id, superAdminPasses(actor) ? 1 : 0).run()
      : null;
    if (!res?.meta.changes) refuse("Only the post's author can make it a question.");
    const author = (await env.DB.prepare('select author_id from posts where id = ?1').bind(params.id).first())?.author_id;
    const line = othersContentAudit(env, actor.id, author, 'content', 'Made a member\'s post a question', { kind: 'post', target: params.id, after: { kind: 'question' } });
    if (line) await line.run();
    return json(null);
  });
}

/** posts.best_answer_id and the answer_votes row rule ("see answer votes on posts you can see"), for a question. */
async function questionState({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  const p = isId(params.id) ? await seePost(env, v, params.id) : null;
  if (!p || p.kind !== 'question') return json(null);
  const { results } = await env.DB.prepare(`select av.comment_id, av.profile_id from answer_votes av join comments c on c.id = av.comment_id
    where c.post_id = ?1 and ${commentSeenSql(v, p.space_id)} order by av.created_at`).bind(p.id).all();
  return json({ best_answer_id: p.best_answer_id ?? null, votes: results });
}

/** The "vote up answers you can see" and "take back your vote" row rules on answer_votes. */
async function voteAnswer({ env, actor, params, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    if (!v.signedIn) refuse('Sign in to vote.');
    if (!d.up) {
      await env.DB.prepare('delete from answer_votes where comment_id = ?1 and profile_id = ?2').bind(String(params.id), v.id).run();
      return json(true);
    }
    await guardModule(env, v, 'polls');
    const c = isId(params.id) ? await env.DB.prepare('select id, post_id, author_id, hidden_at, trashed_at from comments where id = ?1').bind(params.id).first() : null;
    const p = c ? await seePost(env, v, c.post_id) : null;
    const seen = c && p && (await env.DB.prepare(`select 1 from comments c where c.id = ?1 and ${commentSeenSql(v, p.space_id)}`).bind(c.id).first());
    if (!seen || p.kind !== 'question' || c.author_id === v.id) refuse('You can’t vote up your own answer.');
    // The chapter area rule (Chapters, migration 0029): only while its switch is on and the Space is a chapter's.
    { const no = await chapterWriteRefusal(env, v, p.space_id); if (no) refuse(no); }
    await env.DB.prepare('insert into answer_votes (comment_id, profile_id, created_at) values (?1, ?2, ?3) on conflict do nothing').bind(c.id, v.id, nowIso()).run();
    return json(true);
  });
}

/** public.choose_best_answer, and the best_answer notice. */
async function chooseBestAnswer({ env, actor, params, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const p = isId(params.id) ? await env.DB.prepare('select id, kind, author_id, space_id from posts where id = ?1').bind(params.id).first() : null;
    if (!p || p.kind !== 'question') refuse("This isn't a question.");
    if (!v.signedIn || (p.author_id !== v.id && !canModerateSpace(v, p.space_id))) refuse('Only the person who asked can choose the best answer.');
    const answer = d.answer ?? null;
    let who = null;
    if (answer !== null) {
      const c = isId(answer) ? await env.DB.prepare('select author_id from comments where id = ?1 and post_id = ?2 and hidden_at is null and trashed_at is null').bind(answer, p.id).first() : null;
      if (!c) refuse("That answer isn't on this question.");
      who = c.author_id;
    }
    await env.DB.batch([
      env.DB.prepare('update posts set best_answer_id = ?2 where id = ?1').bind(p.id, answer),
      ...(answer !== null ? [...notifyStatements(env, who, 'best_answer', v.id, { post: p.id, comment: answer })] : []),
    ]);
    return json(null);
  });
}

// Discussions ----------------------------------------------------------------------------------------------------

/** The "see categories of Spaces you can see" row rule. */
async function discussionCategories({ env, actor, params }) {
  const v = await viewerOf(env, actor);
  if (!(await canSeeSpace(env, v, params.id))) return json([]);
  const { results } = await env.DB.prepare('select id, space_id, name, description from discussion_categories where space_id = ?1 order by position, name').bind(params.id).all();
  return json(results);
}

/** The "Space moderators manage categories" row rule and the table's checks. */
async function addDiscussionCategory({ env, actor, params, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    if (!v.signedIn || !isId(params.id) || !canModerateSpace(v, params.id)) refuse('Only this Space’s moderators can add categories.');
    if (!(await env.DB.prepare('select 1 from spaces where id = ?1').bind(params.id).first())) refuse('Only this Space’s moderators can add categories.');
    const name = btrim(d.name ?? '');
    const description = btrim(d.description ?? '');
    if (chars(name) < 2 || chars(name) > 40) refuse('A category name needs 2 to 40 characters.');
    if (chars(description) > 200) refuse('Keep the description to 200 characters.');
    if (await env.DB.prepare('select 1 from discussion_categories where space_id = ?1 and name = ?2').bind(params.id, name).first()) {
      refuse('There’s already a category with that name.');
    }
    const id = crypto.randomUUID();
    await env.DB.prepare('insert into discussion_categories (id, space_id, name, description, created_at) values (?1, ?2, ?3, ?4, ?5)').bind(id, params.id, name, description, nowIso()).run();
    return json({ id, space_id: params.id, name, description });
  });
}

/** public.space_discussions: a Space's discussion threads the reader may see, pinned first, then newest activity. */
async function spaceDiscussions({ env, actor, params, url }) {
  const v = await viewerOf(env, actor);
  if (!isId(params.id)) return json([]);
  const category = url.searchParams.get('category') || null;
  const posts = await readablePosts(env, v, `p.space_id = ?2 and p.kind = 'discussion' and (?3 is null or p.category_id = ?3)`, [params.id, category]);
  if (!posts.length) return json([]);
  const comments = await byIds(env, `select c.post_id, count(*) as n, max(c.created_at) as last from comments c
    where c.post_id in ({ids}) and ${commentSeenSql(v, params.id)} group by c.post_id`, posts.map((p) => p.id));
  const stats = new Map(comments.map((c) => [c.post_id, c]));
  const rows = posts.map((p) => {
    const s = stats.get(p.id);
    const last = s?.last && s.last > p.created_at ? s.last : p.created_at;
    return { post_id: p.id, title: p.title, category_id: p.category_id, author_id: p.author_id, created_at: p.created_at, replies: Number(s?.n ?? 0), last_activity: last, pinned: p.pinned === 1 };
  });
  rows.sort((a, b) => Number(b.pinned) - Number(a.pinned) || (a.last_activity < b.last_activity ? 1 : a.last_activity > b.last_activity ? -1 : 0));
  return json(rows.slice(0, 50));
}

/** Making a post a discussion: the "edit own posts, or any post as a moderator" row rule and the check_discussion trigger. */
async function markDiscussion({ env, actor, params, request }) {
  return run(async () => {
    const d = await readJson(request);
    const v = await viewerOf(env, actor);
    const p = v.signedIn && isId(params.id) ? await seePost(env, v, params.id) : null;
    if (!p || (p.author_id !== v.id && !canModerateSpace(v, p.space_id))) refuse(NOT_HERE);
    const title = d.title == null ? null : btrim(d.title);
    const category = d.category_id ?? null;
    if (p.space_id === null) refuse('Discussions live inside a Space.');
    if (title === null || chars(title) < 3 || chars(title) > 140) refuse('A discussion needs a title (3 to 140 characters).');
    if (category !== null && !(isId(category) && (await env.DB.prepare('select 1 from discussion_categories where id = ?1 and space_id = ?2').bind(category, p.space_id).first()))) {
      refuse('That category belongs to another Space.');
    }
    await env.DB.prepare("update posts set kind = 'discussion', title = ?2, category_id = ?3 where id = ?1").bind(p.id, title, category).run();
    return json(true);
  });
}

// Discovery -----------------------------------------------------------------------------------------------------

/** The "discovery settings are readable" row rule. */
async function discovery({ env }) {
  const row = await env.DB.prepare('select sections from discovery_settings order by id desc limit 1').first();
  return json(parse(row?.sections) ?? []);
}

/** public.save_discovery_settings, with its audit line. */
async function saveDiscovery({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request, 32 * 1024);
    const v = await viewerOf(env, actor);
    if (!v.superAdmin) refuse('Only the Super Admin can change Discovery.');
    const sections = d.sections;
    if (!Array.isArray(sections) || sections.length > 12) refuse('Discovery holds up to 12 sections.');
    const text = (x) => (x == null ? '' : typeof x === 'string' ? x : JSON.stringify(x));
    for (const item of sections) {
      const t = text(item?.title);
      if (chars(t) < 2 || chars(t) > 60) refuse('Each section needs a title (2 to 60 characters).');
      if (item?.id == null) refuse('Each section needs an id.');
    }
    if (sections.filter((s) => !(s?.hidden === true || s?.hidden === 'true')).length > 8) refuse('Discovery shows up to 8 sections. Hide one first.');
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare(`insert into discovery_settings (id, sections, updated_at) values (1, ?1, ?2)
        on conflict (id) do update set sections = excluded.sections, updated_at = excluded.updated_at`).bind(JSON.stringify(sections), now),
      auditStatement(env, v.id, 'site', 'Changed the Discovery sections'),
    ]);
    return json(null);
  });
}

/** public.members_near: members in the reader's city who show their location, optionally with a role, with their
 *  roles for the cards. Demo people only while Demo content is on. With wide=1 (Discover's People Near Me), members
 *  elsewhere in the reader's US state follow those in the city, each with what they set themselves as (availability, as on
 *  their member card) and whether they joined in the last 30 days. */
async function membersNear({ env, actor, url }) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn) return json([]);
  const mine = (await env.DB.prepare('select location from profiles where id = ?1').bind(v.id).first())?.location ?? '';
  if (chars(btrim(mine)) < 2) return json([]);
  const city = mine.split(',')[0].toLowerCase();
  const role = url.searchParams.get('role') || null;
  const { results } = await env.DB.prepare(`select p.id, p.handle, p.display_name, p.avatar, p.location, p.availability, p.created_at from profiles p join account_settings s on s.profile_id = p.id
    where p.id <> ?1 and p.deleted_at is null and p.trashed_at is null and coalesce(p.is_ai, 0) = 0 and s.show_location = 1
      and (coalesce(p.is_demo, 0) = 0 or ?2 = 1)
      and (?3 is null or exists (select 1 from profile_roles pr where pr.profile_id = p.id and pr.role_id = ?3))
    order by p.display_name collate nocase`).bind(v.id, v.demo ? 1 : 0, role).all();
  const inCity = (p) => String(p.location ?? '').split(',')[0].toLowerCase() === city;
  const wide = url.searchParams.get('wide') === '1';
  const state = wide ? placeText(mine)?.region : '';
  const monthAgo = Date.now() - 30 * 86_400_000;
  const near = [...results.filter(inCity), ...(state ? results.filter((p) => !inCity(p) && placeText(p.location)?.region === state) : [])].slice(0, state ? 48 : 12);
  const roles = await rolesOf(env, near.map((p) => p.id));
  return json(near.map((p) => ({ id: p.id, handle: p.handle, display_name: p.display_name, avatar: parse(p.avatar), location: p.location, roles: roles.get(p.id) ?? [],
    ...(wide ? { availability: p.availability ?? null, is_new: Date.parse(p.created_at) > monthAgo } : {}) })));
}

// Routes ----------------------------------------------------------------------------------------------------------

export const communityRoutes = [
  { method: 'GET', path: '/search', module: 'search', allow: anyone, handler: search },
  { method: 'GET', path: '/tags/popular', module: 'search', allow: anyone, handler: popularTags },
  { method: 'GET', path: '/saved-posts', module: 'feed', allow: anyone, handler: savedIds },
  { method: 'GET', path: '/saved-posts/posts', module: 'feed', allow: anyone, handler: savedPosts },
  { method: 'POST', path: '/saved-posts', module: 'feed', allow: anyone, handler: setSaved },
  { method: 'GET', path: '/talent/access', module: 'talent', allow: anyone, handler: talentAccess },
  { method: 'GET', path: '/talent/listing', module: 'talent', allow: anyone, handler: myListing },
  { method: 'GET', path: '/talent/union-ask', module: 'talent', allow: anyone, handler: unionAsk },
  { method: 'POST', path: '/talent/listing', module: 'talent', allow: anyone, handler: saveListing },
  { method: 'POST', path: '/talent/listing/remove', module: 'talent', allow: anyone, handler: removeListing },
  { method: 'POST', path: '/talent/find', module: 'talent', allow: member, handler: findTalent },
  { method: 'POST', path: '/talent/contact', module: 'talent', allow: member, handler: contactListing },
  { method: 'GET', path: '/talent/contacts', module: 'talent', allow: anyone, handler: myContacts },
  { method: 'GET', path: '/posts/:id/extra', module: 'polls', allow: anyone, handler: postExtra },
  { method: 'POST', path: '/posts/:id/poll', module: 'polls', allow: member, handler: createPoll },
  { method: 'GET', path: '/posts/:id/poll', module: 'polls', allow: anyone, handler: pollResults },
  { method: 'POST', path: '/posts/:id/poll/vote', module: 'polls', allow: member, handler: voteInPoll },
  { method: 'POST', path: '/posts/:id/question', module: 'polls', allow: member, handler: askQuestion },
  { method: 'GET', path: '/posts/:id/question', module: 'polls', allow: anyone, handler: questionState },
  { method: 'POST', path: '/posts/:id/best-answer', module: 'polls', allow: member, handler: chooseBestAnswer },
  { method: 'POST', path: '/comments/:id/answer-vote', module: 'polls', allow: anyone, handler: voteAnswer },
  { method: 'POST', path: '/posts/:id/discussion', module: 'discussions', allow: member, handler: markDiscussion },
  { method: 'GET', path: '/spaces/:id/discussion-categories', module: 'discussions', allow: anyone, handler: discussionCategories },
  { method: 'POST', path: '/spaces/:id/discussion-categories', module: 'discussions', allow: member, handler: addDiscussionCategory },
  { method: 'GET', path: '/spaces/:id/discussions', module: 'discussions', allow: anyone, handler: spaceDiscussions },
  { method: 'GET', path: '/discovery', module: 'discovery', allow: anyone, handler: discovery },
  { method: 'POST', path: '/discovery', module: 'discovery', allow: member, handler: saveDiscovery },
  { method: 'GET', path: '/discovery/near', module: 'discovery', allow: member, handler: membersNear },
];
