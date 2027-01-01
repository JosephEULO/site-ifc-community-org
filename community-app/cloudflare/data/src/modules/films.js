// Rough Cuts, the Screening room, challenge entries, film feedback, votes, awards and Rough Cuts Insight: the films part
// of piece 6 of moving the app to Cloudflare. Each route stands in for the Supabase function or row rule named next to
// it (20261113130000_community_features_two.sql, 20261114130000_rough_cuts_insight.sql, 20261114150000_rough_cuts_insight_two.sql,
// 20261114160000_staff_edits.sql and 20261117152000_module_switches.sql), with the same refusal words and row shapes.
// Not here, on purpose: the AI guide's milestone job when a film is listed (private.guide_watch_films, piece 9, guides),
// and push notifications (off). Video links are checked with private.is_reel_link only; nothing calls YouTube or Vimeo.
import { anyone, member, superAdminPasses } from '../policies.js';
import { guideJobStatements } from './guides.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement, othersContentAudit } from '../audit.js';
import { notifyStatements } from '../notify.js';
import { Problems, btrim, chars } from '../rules/profile.js';
import { viewerOf, byIds } from '../posts.js';
import { moduleOn } from '../modules.js';
import { awardsToCheck, awardsWaiting, checkedAwards, filmDetailsOn, detailsToSave, detailsRow, linkedMembers } from './filmDetails.js';
import { tierMeets, ruleAllows } from './collectivePlus.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const parse = (s) => { if (s == null) return null; try { return JSON.parse(s); } catch { return null; } };
const ago = (ms) => new Date(Date.now() - ms).toISOString();
/** Postgres left(): characters, not UTF-16 units. */
const left = (s, n) => [...String(s ?? '')].slice(0, n).join('');
/** jsonb ->>: the value as text, or null. */
const txt = (v) => (v === undefined || v === null ? null : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v));
/** (x)::boolean on a ->> value (Postgres accepts t, true, y, yes, on, 1). */
const truthy = (v) => ['t', 'true', 'y', 'yes', 'on', '1'].includes(String(txt(v) ?? '').trim().toLowerCase());
/** private.try_uuid */
const tryId = (v) => { const s = btrim(txt(v) ?? ''); return isId(s) ? s.toLowerCase() : null; };
/** A whole number from JSON, as an int argument to a Supabase function took it, or undefined when it isn't one. */
const intArg = (v) => (v === null || v === undefined ? null : Number.isInteger(v) ? v : typeof v === 'string' && /^-?\d+$/.test(v.trim()) ? Number(v) : undefined);

// The rules behind the functions ------------------------------------------------------------------------------

const TIERS = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];
const rank = (t) => TIERS.indexOf(t);
const canModerate = (v) => v.signedIn && (v.role === 'moderator' || v.role === 'super_admin');
const isSuperAdmin = (v) => v.signedIn && v.role === 'super_admin';

/** private.subscription_gives_access */
function subscriptionGivesAccess(s, now) {
  if (!s) return false;
  if (s.status === 'trialing' || s.status === 'active') return true;
  if (s.status === 'past_due') return Boolean(s.grace_until && s.grace_until > now);
  if (s.status === 'canceled') return Boolean(s.current_period_end && s.current_period_end > now);
  return false;
}

/** private.effective_tier */
async function effectiveTier(env, who) {
  if (!who) return 'community';
  const p = await env.DB.prepare('select tier, deleted_at from profiles where id = ?1').bind(who).first();
  if (!p || p.deleted_at) return 'community';
  const [g, s] = await Promise.all([
    env.DB.prepare('select tier, ends_at from tier_grants where profile_id = ?1').bind(who).first(),
    env.DB.prepare('select * from subscriptions where profile_id = ?1').bind(who).first(),
  ]);
  if (!g && !s) return p.tier ?? 'community';
  const now = nowIso();
  if (g && (!g.ends_at || g.ends_at > now)) return g.tier;
  if (subscriptionGivesAccess(s, now)) return s.tier;
  return 'community';
}

/** private.module_access_for: 'full', 'view' or 'locked' for a module, by the rule in module_access. */
async function moduleAccessFor(env, v, module, tier) {
  if (isSuperAdmin(v)) return 'full';
  const rule = parse((await env.DB.prepare('select rule from module_access where module_id = ?1').bind(module).first())?.rule);
  if (!rule) return 'full';
  const allowed = await ruleAllows(env, v.signedIn && !v.viewAs ? v.id : null, tier, rule);
  if (allowed) return 'full';
  return rule.below === 'view' ? 'view' : 'locked';
}

/** private.film_module */
const filmModule = (kind) => (kind === 'screening' ? 'screening' : 'rough_cuts');
const MODULE_OFF = { rough_cuts: 'Rough Cuts is switched off right now.', screening: 'The Screening room is switched off right now.' };
/** private.module_insert_guard('films' / 'film_child'): new films, feedback, votes, awards and versions stop while the
 *  film's switch is off, unless the person is a moderator (private.module_open). */
async function guardFilmModule(env, v, kind) {
  const m = filmModule(kind);
  if (!(await moduleOn(env, m)) && !canModerate(v)) refuse(MODULE_OFF[m]);
}

/** Everything private.can_watch_film needs about the reader, worked out once. */
export async function watcher(env, v) {
  const staff = canModerate(v);
  const open = { rough_cuts: staff || (await moduleOn(env, 'rough_cuts')), screening: staff || (await moduleOn(env, 'screening')) };
  if (!v.signedIn) return { id: null, staff: false, rough: false, screening: false, filmmaker: false, open, demo: v.demo };
  const tier = v.viewAs ?? (await effectiveTier(env, v.id));
  return {
    id: v.id, staff, open, demo: v.demo,
    rough: (await moduleAccessFor(env, v, 'rough_cuts', tier)) !== 'locked',
    screening: (await moduleAccessFor(env, v, 'screening', tier)) !== 'locked',
    // private.meets_tier('filmmaker')
    filmmaker: isSuperAdmin(v) || (await tierMeets(env, v.viewAs ? null : v.id, tier, 'filmmaker')),
  };
}

const FROM = 'from films f left join profiles o on o.id = f.owner_id';
/** private.can_watch_film as SQL over films f and its owner o; ?1 to ?5 come from watchBinds. */
const WATCH = `(f.owner_id = ?1 or ?2 = 1 or (?1 is not null and f.status = 'listed' and o.trashed_at is null
  and (case f.kind when 'rough_cut' then ?3 else ?4 end) = 1 and (f.audience = 'members' or (f.audience = 'filmmakers' and ?5 = 1))))`;
/** The restrictive "module switch" row rule on films and their feedback, votes, awards and versions. */
const SWITCH = '(case when f.kind = \'screening\' then ?6 else ?7 end) = 1';
const watchBinds = (c) => [c.id, c.staff ? 1 : 0, c.rough ? 1 : 0, c.screening ? 1 : 0, c.filmmaker ? 1 : 0, c.open.screening ? 1 : 0, c.open.rough_cuts ? 1 : 0];

/** Films the reader may read through the row rules (can_watch_film and the module switch); extra SQL binds from ?8. */
export async function readableFilms(env, c, extra, binds = [], tail = '') {
  return (await env.DB.prepare(`select f.* ${FROM} where ${WATCH} and ${SWITCH} ${extra ? 'and ' + extra : ''} ${tail}`)
    .bind(...watchBinds(c), ...binds).all()).results;
}
/** private.can_watch_film for one film (the functions run with the owner's rights, so the module switch doesn't apply). */
async function canWatch(env, c, filmId) {
  if (!isId(filmId)) return false;
  return Boolean(await env.DB.prepare(`select 1 ${FROM} where f.id = ?8 and ${WATCH}`).bind(...watchBinds(c), filmId).first());
}
/** A film's poster (screening_film_details, Joey, Nov 28): anyone who may watch a film that has it, while the switch is
 *  on. The uploader reads their own file anyway (post-images, their own folder). */
export async function canReadFilmPoster(env, v, path) {
  if (!path || !(await filmDetailsOn(env))) return false;
  const { results } = await env.DB.prepare("select id from films where poster_path = ?1 and kind = 'screening' and status <> 'withdrawn'").bind(path).all();
  if (!results.length) return false;
  const c = await watcher(env, v);
  for (const f of results) if (await canWatch(env, c, f.id)) return true;
  return false;
}
const ownsFilm = async (env, v, filmId) => v.signedIn && isId(filmId)
  && Boolean(await env.DB.prepare('select 1 from films where id = ?1 and owner_id = ?2').bind(filmId, v.id).first());
/** private.insight_open */
const insightOpenRow = (f) => Boolean(f && f.insight === 1 && f.status === 'listed'
  && (!f.feedback_opens_at || f.feedback_opens_at <= nowIso()) && (!f.feedback_closes_at || f.feedback_closes_at > nowIso()));
const insightOpen = async (env, filmId) => insightOpenRow(isId(filmId) ? await env.DB.prepare('select * from films where id = ?1').bind(filmId).first() : null);

/** private.is_reel_link: a YouTube or Vimeo address (Postgres' "." matches a line break too, hence the s flag). */
const REEL = [
  /^https:\/\/((www|m)\.)?youtube\.com\/(watch\?([^#]*&)?v=|shorts\/|live\/|embed\/)[A-Za-z0-9_-]{11}([?&#/].*)?$/s,
  /^https:\/\/youtu\.be\/[A-Za-z0-9_-]{11}([?#].*)?$/s,
  /^https:\/\/(www\.)?vimeo\.com\/((channels\/[^/]+|groups\/[^/]+\/videos)\/)?[0-9]{5,12}(\/[0-9a-f]{6,20})?\/?([?#].*)?$/s,
  /^https:\/\/player\.vimeo\.com\/video\/[0-9]{5,12}\/?([?#].*)?$/s,
];
export const isReelLink = (url) => REEL.some((re) => re.test(url));

const filmPath = (kind, id) => (kind === 'rough_cut' ? '/rough-cuts/' : '/screening/') + id;

/** Member cards ("id, handle, display_name, avatar") the reader may see: trashed people only themselves, demo people only
 *  while Demo content is on. Anyone else comes back empty, as Supabase's embedded profile did. */
async function cards(env, c, ids) {
  const rows = await byIds(env, 'select id, handle, display_name, avatar, is_demo, trashed_at from profiles where id in ({ids})', ids);
  return new Map(rows.filter((p) => (!p.trashed_at || p.id === c.id) && (p.is_demo !== 1 || c.demo))
    .map((p) => [p.id, { id: p.id, handle: p.handle, display_name: p.display_name, avatar: parse(p.avatar) }]));
}

/** Film rows as supabaseCollab.ts reads them (FILM with the owner card and awards), with public.film_vote_counts folded in. */
export async function filmRows(env, c, films) {
  if (!films.length) return [];
  const ids = films.map((f) => f.id);
  // screening_film_details (Joey, Nov 28): a Screening Room film's details, while the switch is on.
  const detailsOn = films.some((f) => f.kind === 'screening') && (await filmDetailsOn(env));
  const [owners, awards, votes, linked] = await Promise.all([
    cards(env, c, films.map((f) => f.owner_id)),
    byIds(env, 'select id, film_id, title from film_awards where film_id in ({ids}) order by created_at, rowid', ids),
    byIds(env, 'select film_id, count(*) as n, max(profile_id = ?1) as mine from film_votes where film_id in ({ids}) group by film_id', ids, [c.id]),
    detailsOn ? cards(env, c, linkedMembers(films.filter((f) => f.kind === 'screening'))) : new Map(),
  ]);
  const byFilm = new Map(votes.map((x) => [x.film_id, x]));
  return films.map((f) => ({
    id: f.id, kind: f.kind, title: f.title, logline: f.logline, video_url: f.video_url, runtime_minutes: f.runtime_minutes, credits: f.credits,
    feedback_wanted: f.feedback_wanted, audience: f.audience, challenge_id: f.challenge_id, status: f.status, review_note: f.review_note,
    created_at: f.created_at, listed_at: f.listed_at, insight: f.insight === 1, owner: owners.get(f.owner_id) ?? null,
    awards: awards.filter((a) => a.film_id === f.id).map((a) => ({ id: a.id, title: a.title })),
    votes: Number(byFilm.get(f.id)?.n ?? 0), mine: byFilm.get(f.id)?.mine === 1, synopsis: f.synopsis ?? '',
    ...(detailsOn && f.kind === 'screening' ? { details: detailsRow(f, linked) } : {}),
    // Awards or credits added since the team last looked: only the team and the filmmaker are told.
    ...(detailsOn && c.id && (c.staff || f.owner_id === c.id) && awardsWaiting(f) ? { awards_waiting: true } : {}),
  }));
}

// Rough Cuts and the Screening room: reading ---------------------------------------------------------------------

/** "watch the films you may see" on films: one kind, newest first, withdrawn films left out, at most 100. */
async function listFilms(env, actor, url) {
  const v = await viewerOf(env, actor);
  const c = await watcher(env, v);
  const kind = url.searchParams.get('kind') ?? '';
  return json(await filmRows(env, c, await readableFilms(env, c, "f.kind = ?8 and f.status <> 'withdrawn'", [kind], 'order by f.created_at desc limit 100')));
}

/** The same rule for one film, or null. */
async function getFilm(env, actor, params) {
  const v = await viewerOf(env, actor);
  const c = await watcher(env, v);
  if (!isId(params.id)) return json(null);
  return json((await filmRows(env, c, await readableFilms(env, c, "f.id = ?8 and f.status <> 'withdrawn'", [params.id])))[0] ?? null);
}

/** A challenge's listed entries, newest listing first. */
async function challengeEntries(env, actor, params) {
  const v = await viewerOf(env, actor);
  const c = await watcher(env, v);
  if (!isId(params.id)) return json([]);
  return json(await filmRows(env, c, await readableFilms(env, c, "f.challenge_id = ?8 and f.status = 'listed'", [params.id], 'order by f.listed_at desc')));
}

// Sharing a film ---------------------------------------------------------------------------------------------------

/** public.submit_film's checks; the film's id and the insert, for the caller's batch. */
async function newFilm(env, v, c, d) {
  const kind = txt(d.kind);
  const url = btrim(txt(d.videoUrl) ?? '');
  const challenge = tryId(d.challengeId);
  const t = chars(btrim(txt(d.title) ?? ''));
  const l = chars(btrim(txt(d.logline) ?? ''));
  if (!v.signedIn) refuse('Sign in to share a film.');
  if (kind !== 'rough_cut' && kind !== 'screening') refuse('Choose Rough Cuts or the Screening room.');
  if (kind === 'rough_cut' && !c.filmmaker) refuse('Sharing Rough Cuts starts at Collective+ Creator.');
  if (kind === 'screening' && !c.screening) refuse("The Screening room isn't part of your membership.");
  const problems = [];
  if (t < 2 || t > 100) problems.push('Give the film a title (2 to 100 characters).');
  if (l < 10 || l > 300) problems.push('Write a logline of 10 to 300 characters.');
  if (!isReelLink(url)) problems.push('Add a YouTube or Vimeo link. Films are shown from those sites, never uploaded here.');
  const rt = txt(d.runtimeMinutes);
  if (rt !== null && (!/^\d{1,3}$/.test(rt) || Number(rt) < 1 || Number(rt) > 300)) problems.push('Runtime is 1 to 300 minutes.');
  if (!truthy(d.consentRights)) problems.push('Confirm you have the rights to share this film.');
  if (!truthy(d.consentPeople)) problems.push('Confirm everyone on screen agreed to be shown to members.');
  const audience = txt(d.audience) ?? 'members';
  if (kind === 'screening' && audience !== 'members') problems.push('Screening room films are shown to all members.');
  if (!['members', 'filmmakers', 'team'].includes(audience)) problems.push('Choose who can watch.');
  if (challenge && !(await env.DB.prepare("select 1 from projects where id = ?1 and kind = 'challenge' and status = 'open' and trashed_at is null").bind(challenge).first())) {
    problems.push("That challenge isn't open.");
  }
  if (problems.length) throw new Problems(problems);
  const today = await env.DB.prepare('select count(*) as n from films where owner_id = ?1 and created_at > ?2').bind(v.id, ago(86400e3)).first();
  if (today.n >= 5) refuse("You've shared 5 films today. Try again tomorrow.");
  await guardFilmModule(env, v, kind);
  // The synopsis is kept for every film (Rough Cuts' box, Nov 26); the other details only for a Screening Room film
  // while screening_film_details is on (Joey, Nov 28).
  const details = kind === 'screening' && (await filmDetailsOn(env))
    ? await detailsToSave(env, v, d)
    : await detailsToSave(env, v, Object.prototype.hasOwnProperty.call(d, 'synopsis') ? { synopsis: d.synopsis } : {});
  const id = crypto.randomUUID();
  const now = nowIso();
  const listed = kind === 'rough_cut';
  return {
    id, kind, url, runtime: rt === null ? null : Number(rt),
    insert: (extra = {}) => env.DB.prepare(`insert into films (id, kind, owner_id, title, logline, video_url, runtime_minutes, credits, feedback_wanted, audience,
        challenge_id, consent_rights, consent_people, status, created_at, listed_at, insight, genre, film_format, stage, director, statement, feedback_opens_at, feedback_closes_at,
        synopsis, poster_path, release_year, film_people, laurels, trailer_url, film_language, subtitles, content_advisory)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1, 1, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29, ?30, ?31)`)
      .bind(id, kind, v.id, btrim(txt(d.title)), btrim(txt(d.logline)), url, rt === null ? null : Number(rt), left(btrim(txt(d.credits) ?? ''), 1500),
        left(btrim(txt(d.feedbackWanted) ?? ''), 500), audience, challenge, listed ? 'listed' : 'pending', now, listed ? now : null,
        extra.insight ? 1 : 0, extra.genre ?? details.genre ?? '', extra.format ?? details.film_format ?? '', extra.stage ?? '', extra.director ?? '', extra.statement ?? '',
        extra.opens ?? null, extra.closes ?? null, details.synopsis ?? '', details.poster_path ?? null, details.release_year ?? null, details.film_people ?? '[]',
        details.laurels ?? '[]', details.trailer_url ?? '', details.film_language ?? '', details.subtitles ?? '', details.content_advisory ?? ''),
  };
}

/** public.submit_film: the new film's id. Rough Cuts are listed at once; Screening room films wait for a moderator. */
async function submitFilm(env, actor, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  const f = await newFilm(env, v, await watcher(env, v), d);
  await f.insert().run();
  return json(f.id);
}

/** public.review_film */
async function reviewFilm(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  if (!canModerate(v)) refuse('Only community moderators review Screening room films.');
  if (d.decision !== 'listed' && d.decision !== 'declined') refuse('Choose list or decline.');
  const f = isId(params.id) ? await env.DB.prepare('select * from films where id = ?1').bind(params.id).first() : null;
  if (!f || f.status === 'withdrawn') refuse("That film isn't here.");
  const now = nowIso();
  const note = left(btrim(txt(d.note) ?? ''), 500);
  // Listing a film checks its awards and credits too, and so does listing it again after the filmmaker added some
  // (LAUREL-001). Nobody checks their own.
  const own = f.owner_id === v.id;
  const again = d.decision === 'listed' && awardsWaiting(f);
  if (again && own) refuse('Someone else on the team checks the awards and credits on your own film.');
  const saw = d.decision !== 'listed' || f.kind !== 'screening' || (own && f.status === 'listed') ? f : own ? awardsToCheck(f) : checkedAwards(f);
  await env.DB.batch([
    env.DB.prepare(`update films set status = ?2, review_note = ?3, reviewed_by = ?4,
      listed_at = case when ?2 = 'listed' then coalesce(listed_at, ?5) else null end where id = ?1`).bind(f.id, d.decision, note || null, v.id, now),
    // Not if the filmmaker saved something else in the meantime: that waits for its own look.
    env.DB.prepare('update films set film_people = ?2, laurels = ?3 where id = ?1 and film_people = ?4 and laurels = ?5').bind(f.id, saw.film_people, saw.laurels, f.film_people, f.laurels),
    ...(again ? [] : notifyStatements(env, f.owner_id, 'film_review', v.id, { link: '/screening/' + f.id, detail: d.decision })),
    auditStatement(env, v.id, 'content', again ? 'Checked the awards and credits on a Screening room film' : d.decision === 'listed' ? 'Listed a film in the Screening room' : 'Declined a Screening room film'),
    ...(await guideJobStatements(env, 'film', { old: f, next: { status: d.decision } })),
  ]);
  return json(true);
}

/** public.withdraw_film */
async function withdrawFilm(env, actor, params) {
  const v = await viewerOf(env, actor);
  const r = isId(params.id) && v.signedIn ? await env.DB.prepare("update films set status = 'withdrawn', listed_at = null where id = ?1 and (owner_id = ?2 or ?3 = 1) and status <> 'withdrawn'")
    .bind(params.id, v.id, superAdminPasses(v) ? 1 : 0).run() : null;
  if (!r?.meta.changes) refuse("That film isn't yours to take down.");
  // SA-001: the Super Admin taking down someone else's film is logged.
  const f = await env.DB.prepare('select owner_id, title from films where id = ?1').bind(params.id).first();
  const line = othersContentAudit(env, v.id, f?.owner_id, 'content', `Took down the film ${f?.title ?? ''}`.trim(), { kind: 'film', target: params.id, after: { status: 'withdrawn' }, action: 'delete' });
  if (line) await line.run();
  return json(true);
}

/** The columns update_film can change, as to_jsonb shows them; private.log_staff_edit compares these. */
const EDITABLE = ['title', 'logline', 'runtime_minutes', 'credits', 'feedback_wanted', 'genre', 'film_format', 'stage', 'director', 'statement',
  'synopsis', 'poster_path', 'release_year', 'film_people', 'laurels', 'trailer_url', 'film_language', 'subtitles', 'content_advisory'];
/** jsonb keeps an object's keys shortest first, then in byte order; "Changed the ..." lists them that way. */
const jsonbOrder = (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

/** public.update_film: the owner, community moderators and the Super Admin; anyone else's edit is logged. */
async function updateFilm(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  if (!v.signedIn) refuse('Sign in first.');
  if (d === null || typeof d !== 'object' || Array.isArray(d)) refuse('Nothing to save.');
  const f = isId(params.id) ? await env.DB.prepare("select * from films where id = ?1 and status <> 'withdrawn'").bind(params.id).first() : null;
  if (!f) refuse("That film isn't here.");
  if (f.owner_id !== v.id && !canModerate(v)) refuse('Only the filmmaker, moderators and the Super Admin can edit this film.');
  const len = (k) => chars(btrim(txt(d[k]) ?? ''));
  const problems = [];
  const t = len('title'), l = len('logline');
  if (t < 2 || t > 100) problems.push('Give the film a title (2 to 100 characters).');
  if (l < 10 || l > 300) problems.push('Write a logline of 10 to 300 characters.');
  const rt = txt(d.runtimeMinutes);
  if (rt !== null && (!/^\d{1,3}$/.test(rt) || Number(rt) < 1 || Number(rt) > 300)) problems.push('Runtime is 1 to 300 minutes.');
  if (len('credits') > 1500) problems.push('Credits are up to 1,500 characters.');
  if (len('feedbackWanted') > 500) problems.push('What you want feedback on is up to 500 characters.');
  if (len('genre') > 40) problems.push('Genre is up to 40 characters.');
  if (len('format') > 40) problems.push('Format is up to 40 characters.');
  if (len('stage') > 40) problems.push('Stage is up to 40 characters.');
  if (len('director') > 100) problems.push('Director is up to 100 characters.');
  if (len('statement') > 1500) problems.push("The filmmaker's statement is up to 1,500 characters.");
  if (problems.length) throw new Problems(problems);
  const insight = f.insight === 1;
  const given = (k) => Object.prototype.hasOwnProperty.call(d, k);
  // The synopsis on any film; a Screening Room film's other details while screening_film_details is on (Joey, Nov 28).
  const screeningDetails = f.kind === 'screening' && (await filmDetailsOn(env));
  const det = await detailsToSave(env, v, screeningDetails ? d : (given('synopsis') ? { synopsis: d.synopsis } : {}), f);
  const keep = (col) => (Object.prototype.hasOwnProperty.call(det, col) ? det[col] : f[col]);
  const n = {
    title: btrim(txt(d.title)), logline: btrim(txt(d.logline)), runtime_minutes: rt === null ? null : Number(rt), credits: btrim(txt(d.credits) ?? ''),
    feedback_wanted: insight ? f.feedback_wanted : btrim(txt(d.feedbackWanted) ?? ''),
    genre: insight && given('genre') ? btrim(txt(d.genre) ?? '') : keep('genre'),
    film_format: insight && given('format') ? btrim(txt(d.format) ?? '') : keep('film_format'),
    stage: insight && given('stage') ? btrim(txt(d.stage) ?? '') : f.stage,
    director: insight && given('director') ? btrim(txt(d.director) ?? '') : f.director,
    statement: insight && given('statement') ? btrim(txt(d.statement) ?? '') : f.statement,
    synopsis: keep('synopsis') ?? '', poster_path: keep('poster_path') ?? null, release_year: keep('release_year') ?? null, film_people: keep('film_people') ?? '[]',
    laurels: keep('laurels') ?? '[]', trailer_url: keep('trailer_url') ?? '', film_language: keep('film_language') ?? '', subtitles: keep('subtitles') ?? '',
    content_advisory: keep('content_advisory') ?? '',
  };
  const out = [env.DB.prepare(`update films set title = ?2, logline = ?3, runtime_minutes = ?4, credits = ?5, feedback_wanted = ?6, genre = ?7, film_format = ?8,
    stage = ?9, director = ?10, statement = ?11, synopsis = ?12, poster_path = ?13, release_year = ?14, film_people = ?15, laurels = ?16, trailer_url = ?17,
    film_language = ?18, subtitles = ?19, content_advisory = ?20 where id = ?1`).bind(f.id, ...EDITABLE.map((k) => n[k]))];
  if (f.owner_id !== v.id) {
    // private.log_staff_edit: only what changed, nothing when nothing did.
    const changed = EDITABLE.filter((k) => f[k] !== n[k]).sort(jsonbOrder);
    if (changed.length) {
      out.push(auditStatement(env, v.id, 'content', 'Edited the film ' + f.title, {
        kind: 'film', target: f.id,
        before: Object.fromEntries(changed.map((k) => [k, f[k]])), after: Object.fromEntries(changed.map((k) => [k, n[k]])),
        detail: 'Changed the ' + changed.map((k) => k.replace(/_/g, ' ')).join(', '),
      }));
    }
  }
  await env.DB.batch(out);
  return json(true);
}

// Feedback, votes and awards -----------------------------------------------------------------------------------------

/** "feedback shows with its film": a film you may watch (and whose switch is on), hidden feedback only for moderators,
 *  trashed people's never; oldest first. */
async function listFeedback(env, actor, params) {
  const v = await viewerOf(env, actor);
  const c = await watcher(env, v);
  if (!isId(params.id) || !(await readableFilms(env, c, 'f.id = ?8', [params.id])).length) return json([]);
  const { results } = await env.DB.prepare(`select x.id, x.body, x.at_seconds, x.created_at, x.hidden_at, x.author_id from film_feedback x
    left join profiles a on a.id = x.author_id
    where x.film_id = ?1 and (x.hidden_at is null or ?2 = 1) and a.trashed_at is null order by x.created_at, x.rowid`).bind(params.id, c.staff ? 1 : 0).all();
  const authors = await cards(env, c, results.map((r) => r.author_id));
  return json(results.map(({ author_id, ...r }) => ({ ...r, author: authors.get(author_id) ?? null })));
}

/** public.add_film_feedback: the new feedback's id. */
async function addFeedback(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  const words = btrim(txt(d.body) ?? '');
  if (!v.signedIn) refuse('Sign in to leave feedback.');
  const c = await watcher(env, v);
  if (!(await canWatch(env, c, params.id))) refuse("That film isn't here.");
  const f = await env.DB.prepare("select id, kind, owner_id, insight from films where id = ?1 and status = 'listed'").bind(params.id).first();
  if (!f) refuse('Feedback opens once the film is listed.');
  if (chars(words) < 2 || chars(words) > 2000) refuse('Feedback is 2 to 2,000 characters.');
  const at = intArg(d.atSeconds);
  if (at === undefined || (at !== null && (at < 0 || at > 18000))) refuse("That time code isn't in the film.");
  const recent = await env.DB.prepare('select count(*) as n from film_feedback where author_id = ?1 and created_at > ?2').bind(v.id, ago(10 * 60e3)).first();
  if (recent.n >= 20) refuse("You're leaving feedback very fast. Wait a few minutes.");
  await guardFilmModule(env, v, f.kind);
  // private.no_public_notes_on_insight
  if (f.insight === 1) refuse('This film collects private notes. Use the notes beside the player.');
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare('insert into film_feedback (id, film_id, author_id, body, at_seconds, created_at) values (?1, ?2, ?3, ?4, ?5, ?6)').bind(id, f.id, v.id, words, at, nowIso()),
    ...notifyStatements(env, f.owner_id, 'film_feedback', v.id, { link: filmPath(f.kind, f.id) }),
  ]);
  return json(id);
}

/** public.hide_film_feedback */
async function hideFeedback(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  if (!canModerate(v)) refuse('Only community moderators can hide feedback.');
  const r = isId(params.id) ? await env.DB.prepare('update film_feedback set hidden_at = ?2 where id = ?1').bind(params.id, d.hidden ? nowIso() : null).run() : null;
  if (!r?.meta.changes) refuse("That feedback isn't here.");
  return json(true);
}

/** public.vote_for_film: the film's vote count after the change. */
async function voteForFilm(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  if (!v.signedIn) refuse('Sign in to vote.');
  const f = isId(params.id) ? await env.DB.prepare("select id, kind, owner_id from films where id = ?1 and kind = 'screening' and status = 'listed'").bind(params.id).first() : null;
  if (!f || !(await canWatch(env, await watcher(env, v), f.id))) refuse('Voting is for films in the Screening room.');
  if (f.owner_id === v.id) refuse("You can't vote for your own film.");
  let change;
  if (d.voted) {
    await guardFilmModule(env, v, f.kind);
    change = env.DB.prepare('insert into film_votes (film_id, profile_id, created_at) values (?1, ?2, ?3) on conflict do nothing').bind(f.id, v.id, nowIso());
  } else {
    change = env.DB.prepare('delete from film_votes where film_id = ?1 and profile_id = ?2').bind(f.id, v.id);
  }
  const res = await env.DB.batch([change, env.DB.prepare('select count(*) as n from film_votes where film_id = ?1').bind(f.id)]);
  return json(Number(res[1].results[0].n));
}

/** public.give_film_award: the award's id. */
async function giveAward(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  if (!isSuperAdmin(v)) refuse('Only the Super Admin gives awards.');
  const f = isId(params.id) ? await env.DB.prepare("select id, kind, owner_id from films where id = ?1 and status = 'listed'").bind(params.id).first() : null;
  if (!f) refuse('Awards go to listed films.');
  const title = btrim(txt(d.title) ?? '');
  if (chars(title) < 2 || chars(title) > 60) refuse('Name the award (2 to 60 characters).');
  await guardFilmModule(env, v, f.kind);
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare('insert into film_awards (id, film_id, title, given_by, created_at) values (?1, ?2, ?3, ?4, ?5)').bind(id, f.id, title, v.id, nowIso()),
    ...notifyStatements(env, f.owner_id, 'film_award', v.id, { link: filmPath(f.kind, f.id) }),
    auditStatement(env, v.id, 'content', 'Gave a film award', { detail: title }),
  ]);
  return json(id);
}

/** public.remove_film_award */
async function removeAward(env, actor, params) {
  const v = await viewerOf(env, actor);
  if (!isSuperAdmin(v)) refuse('Only the Super Admin removes awards.');
  const r = isId(params.id) ? await env.DB.prepare('delete from film_awards where id = ?1').bind(params.id).run() : null;
  if (!r?.meta.changes) refuse("That award isn't here.");
  return json(true);
}

// Rough Cuts Insight ---------------------------------------------------------------------------------------------------

const INSIGHT_KEYS = ['story', 'structure', 'dialogue', 'pacing', 'editing', 'performances', 'direction', 'cinematography', 'sound',
  'design', 'originality', 'engagement', 'technical'];

/** private.clean_insight_config: the filmmaker's categories and questions, checked and tidied. */
export function cleanInsightConfig(categories, questions) {
  if (!Array.isArray(categories) || categories.length === 0) refuse('Choose at least one feedback category.');
  if (categories.length > 20) refuse('Choose up to 20 feedback categories.');
  const outC = [];
  const keys = [];
  for (const c0 of categories) {
    const c = c0 && typeof c0 === 'object' && !Array.isArray(c0) ? c0 : {};
    const key = btrim(txt(c.key) ?? '').toLowerCase();
    const label = btrim(txt(c.label) ?? '');
    const custom = truthy(c.custom);
    if (custom) {
      if (!/^custom-[a-z0-9-]{1,30}$/.test(key)) refuse('A custom category needs a name.');
      if (chars(label) < 2 || chars(label) > 40) refuse('Name each custom category in 2 to 40 characters.');
    } else if (!INSIGHT_KEYS.includes(key)) {
      refuse("That feedback category isn't one of the choices.");
    }
    if (keys.includes(key)) refuse('Each category can be chosen once.');
    keys.push(key);
    outC.push({ key, label: left(label, 40), custom, rating: truthy(c.rating), timecode: c.timecode === undefined || c.timecode === null ? true : truthy(c.timecode) });
  }
  const qs = questions ?? [];
  if (!Array.isArray(qs)) refuse('Questions are a list.');
  if (qs.length > 10) refuse('Ask up to 10 questions.');
  const outQ = qs.map((q0, i) => {
    const q = q0 && typeof q0 === 'object' && !Array.isArray(q0) ? q0 : {};
    const text = btrim(txt(q.text) ?? '');
    if (chars(text) < 5 || chars(text) > 300) refuse('Each question is 5 to 300 characters.');
    const cat = txt(q.categoryKey);
    if (cat !== null && !keys.includes(cat)) refuse('A question belongs to one of the chosen categories, or to the whole film.');
    return { id: 'q' + (i + 1), categoryKey: cat, text };
  });
  return { categories: outC, questions: outQ };
}

/** A timestamptz from the form, or null; undefined when it can't be read. */
const when = (v) => {
  const s = txt(v);
  if (s === null || s === '') return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
};

/** public.submit_insight_film: the new film's id. A Rough Cut with private notes, its first version and its questions. */
async function submitInsightFilm(env, actor, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request, 64 * 1024);
  if (!v.signedIn) refuse('Sign in to share a film.');
  const cfg = cleanInsightConfig(d.categories ?? [], d.questions ?? []);
  const label = btrim(txt(d.versionLabel) ?? 'V1');
  if (chars(label) < 1 || chars(label) > 30) refuse('Name the version in up to 30 characters, like V1.');
  const opens = when(d.opensAt), closes = when(d.closesAt);
  if (opens === undefined || closes === undefined) refuse('Check the dates feedback opens and closes.');
  if (closes !== null && closes <= (opens ?? nowIso())) refuse('Feedback has to close after it opens.');
  // The usual checks for a Rough Cut (tier, title, logline, link, consent, five a day) are submit_film's.
  const f = await newFilm(env, v, await watcher(env, v), {
    kind: 'rough_cut', title: d.title, logline: d.logline, videoUrl: d.videoUrl, runtimeMinutes: d.runtimeMinutes, credits: d.credits,
    feedbackWanted: '', audience: d.audience ?? 'members', consentRights: d.consentRights, consentPeople: d.consentPeople,
    ...(Object.prototype.hasOwnProperty.call(d, 'synopsis') ? { synopsis: d.synopsis } : {}),
  });
  const now = nowIso();
  await env.DB.batch([
    f.insert({
      insight: true, genre: left(btrim(txt(d.genre) ?? ''), 40), format: left(btrim(txt(d.format) ?? ''), 40), stage: left(btrim(txt(d.stage) ?? ''), 40),
      director: left(btrim(txt(d.director) ?? ''), 100), statement: left(btrim(txt(d.statement) ?? ''), 1500), opens, closes,
    }),
    env.DB.prepare('insert into film_versions (id, film_id, label, video_url, runtime_seconds, is_current, created_at) values (?1, ?2, ?3, ?4, ?5, 1, ?6)')
      .bind(crypto.randomUUID(), f.id, label, f.url, f.runtime === null ? null : f.runtime * 60, now),
    env.DB.prepare('insert into insight_configs (id, film_id, revision, categories, questions, created_at) values (?1, ?2, 1, ?3, ?4, ?5)')
      .bind(crypto.randomUUID(), f.id, JSON.stringify(cfg.categories), JSON.stringify(cfg.questions), now),
  ]);
  return json(f.id);
}

const versionRow = (x) => ({ id: x.id, label: x.label, video_url: x.video_url, runtime_seconds: x.runtime_seconds, is_current: x.is_current === 1, created_at: x.created_at });
const configRow = (x) => ({ id: x.id, revision: x.revision, categories: parse(x.categories) ?? [], questions: parse(x.questions) ?? [], created_at: x.created_at });

/** What getInsightFilm reads: the film's Insight columns (through the films row rules), its versions ("versions show with
 *  their film"), every set of questions ("questions show with their film") and public.insight_film_open. Null when the
 *  reader can't see the film. */
async function getInsightFilm(env, actor, params) {
  const v = await viewerOf(env, actor);
  const c = await watcher(env, v);
  if (!isId(params.id)) return json(null);
  const f = (await readableFilms(env, c, "f.id = ?8 and f.status <> 'withdrawn'", [params.id]))[0];
  if (!f) return json(null);
  const [versions, configs] = await Promise.all([
    env.DB.prepare('select * from film_versions where film_id = ?1 order by created_at, rowid').bind(f.id).all(),
    env.DB.prepare('select * from insight_configs where film_id = ?1 order by revision').bind(f.id).all(),
  ]);
  return json({
    id: f.id, owner_id: f.owner_id, status: f.status, insight: f.insight === 1, genre: f.genre, film_format: f.film_format, stage: f.stage,
    director: f.director, statement: f.statement, feedback_opens_at: f.feedback_opens_at, feedback_closes_at: f.feedback_closes_at,
    // public.insight_film_open: can watch, feedback is open, and it isn't your own film.
    open: insightOpenRow(f) && f.owner_id !== v.id,
    versions: versions.results.map(versionRow), configs: configs.results.map(configRow),
  });
}

const noteRow = (n, viewer) => ({
  id: n.id, version_id: n.version_id, config_id: n.config_id, category_key: n.category_key, sentiment: n.sentiment, rating: n.rating,
  question_id: n.question_id, body: n.body, at_seconds: n.at_seconds, created_at: n.created_at, updated_at: n.updated_at, hidden_at: n.hidden_at, viewer,
});

/** "your own notes, or all notes on your film": moderators are not let in here; the Super Admin is (read only). Time code first (none first), then age. */
async function listInsightNotes(env, actor, params) {
  const v = await viewerOf(env, actor);
  if (!v.signedIn || !isId(params.id)) return json([]);
  // The filmmaker reads every note; so does the Super Admin, read only (the owner, Dec 13, 2026). View as drops it.
  const mine = (await ownsFilm(env, v, params.id)) || superAdminPasses(v);
  const { results } = await env.DB.prepare(`select * from insight_notes where film_id = ?1 and (viewer_id = ?2 or ?3 = 1)
    order by at_seconds is not null, at_seconds, created_at, rowid`).bind(params.id, v.id, mine ? 1 : 0).all();
  const viewers = await cards(env, { id: v.id, demo: v.demo }, results.map((n) => n.viewer_id));
  return json(results.map((n) => noteRow(n, viewers.get(n.viewer_id) ?? null)));
}

/** public.mark_insight_viewed: a member opening a version of an Insight film they can watch, counted once. */
async function markInsightViewed(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  if (!v.signedIn || v.gone) return json(true);
  if (!isId(params.id) || !(await env.DB.prepare('select 1 from films where id = ?1 and insight = 1').bind(params.id).first())
    || !(await canWatch(env, await watcher(env, v), params.id)) || (await ownsFilm(env, v, params.id))) return json(true);
  if (!isId(d.version) || !(await env.DB.prepare('select 1 from film_versions where id = ?1 and film_id = ?2').bind(d.version, params.id).first())) {
    refuse("That version isn't part of this film.");
  }
  await env.DB.prepare('insert into insight_views (version_id, viewer_id, film_id, first_seen_at) values (?1, ?2, ?3, ?4) on conflict do nothing')
    .bind(d.version, v.id, params.id, nowIso()).run();
  return json(true);
}

/** public.insight_view_counts: for the film's owner, how many people opened each version (counts only). */
async function insightViewCounts(env, actor, params) {
  const v = await viewerOf(env, actor);
  if (!superAdminPasses(v) && !(await ownsFilm(env, v, params.id))) refuse('Only the filmmaker sees who opened their film.');
  const { results } = await env.DB.prepare(`select v.id, (select count(*) from insight_views x where x.version_id = v.id) as n
    from film_versions v where v.film_id = ?1`).bind(params.id).all();
  return json(Object.fromEntries(results.map((r) => [r.id, Number(r.n)])));
}

/** public.save_insight_note: a new note, or a change to one of your own; the note's id. */
async function saveInsightNote(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const note = await readJson(request);
  const film = params.id;
  const key = btrim(txt(note.categoryKey) ?? '');
  const feel = txt(note.sentiment);
  const words = btrim(txt(note.body) ?? '');
  const q = btrim(txt(note.questionId) ?? '') || null;
  if (!v.signedIn) refuse('Sign in to leave feedback.');
  if (!(await canWatch(env, await watcher(env, v), film))) refuse("That film isn't here.");
  if (await ownsFilm(env, v, film)) refuse('Filmmakers read the notes; viewers write them.');
  if (!(await insightOpen(env, film))) refuse("Feedback isn't open on this film right now.");
  let existing = null, cfg, version;
  if (txt(note.id) !== null) {
    const nid = tryId(note.id);
    existing = nid ? await env.DB.prepare('select * from insight_notes where id = ?1 and film_id = ?2 and viewer_id = ?3').bind(nid, film, v.id).first() : null;
    if (!existing) refuse("That note isn't yours to change.");
    cfg = await env.DB.prepare('select * from insight_configs where id = ?1').bind(existing.config_id).first();
    version = existing.version_id;
  } else {
    cfg = await env.DB.prepare('select * from insight_configs where film_id = ?1 order by revision desc limit 1').bind(film).first();
    version = (await env.DB.prepare('select id from film_versions where film_id = ?1 and is_current = 1').bind(film).first())?.id ?? null;
  }
  const categories = parse(cfg?.categories) ?? [];
  const questions = parse(cfg?.questions) ?? [];
  const cat = categories.find((x) => x?.key === key);
  if (!cat) refuse('Choose one of the categories the filmmaker asked about.');
  if (!['positive', 'concern', 'mixed'].includes(feel)) refuse('Say whether it works, is a concern, or is mixed.');
  if (chars(words) < 2 || chars(words) > 2000) refuse('A note is 2 to 2,000 characters.');
  let stars = null, at = null;
  if (txt(note.rating) !== null) {
    if (!truthy(cat.rating)) refuse("The filmmaker didn't ask for a rating here.");
    if (!/^[1-5]$/.test(txt(note.rating))) refuse('Ratings are 1 to 5.');
    stars = Number(txt(note.rating));
  }
  if (txt(note.atSeconds) !== null) {
    if (!/^\d{1,5}$/.test(txt(note.atSeconds))) refuse("That time code isn't in the film.");
    at = Number(txt(note.atSeconds));
    const runtime = (await env.DB.prepare('select runtime_seconds from film_versions where id = ?1').bind(version).first())?.runtime_seconds ?? null;
    if (at > (runtime ?? 18000)) refuse('That time code is past the end of the film.');
  }
  if (q !== null && !questions.some((x) => x?.id === q)) refuse("That question isn't asked here.");
  const now = nowIso();
  if (existing) {
    await env.DB.prepare(`update insight_notes set category_key = ?2, sentiment = ?3, rating = ?4, question_id = ?5, body = ?6, at_seconds = ?7, updated_at = ?8
      where id = ?1`).bind(existing.id, key, feel, stars, q, words, at, now).run();
    return json(existing.id);
  }
  const recent = await env.DB.prepare('select count(*) as n from insight_notes where viewer_id = ?1 and created_at > ?2').bind(v.id, ago(10 * 60e3)).first();
  if (recent.n >= 40) refuse("You're leaving notes very fast. Wait a few minutes.");
  const firstNote = !(await env.DB.prepare('select 1 from insight_notes where film_id = ?1 and version_id = ?2 and viewer_id = ?3').bind(film, version, v.id).first());
  const id = crypto.randomUUID();
  const out = [env.DB.prepare(`insert into insight_notes (id, film_id, version_id, config_id, viewer_id, category_key, sentiment, rating, question_id, body, at_seconds,
    created_at, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)`).bind(id, film, version, cfg.id, v.id, key, feel, stars, q, words, at, now)];
  // One notice per viewer per version, with no words in it.
  if (firstNote) {
    const owner = (await env.DB.prepare('select owner_id from films where id = ?1').bind(film).first())?.owner_id ?? null;
    out.push(...notifyStatements(env, owner, 'film_feedback', v.id, { link: '/rough-cuts/' + film }));
  }
  await env.DB.batch(out);
  return json(id);
}

/** public.delete_insight_note */
async function deleteInsightNote(env, actor, params) {
  const v = await viewerOf(env, actor);
  const n = isId(params.id) ? await env.DB.prepare('select id, film_id from insight_notes where id = ?1 and viewer_id = ?2').bind(params.id, v.id).first() : null;
  if (!n) refuse("That note isn't yours to delete.");
  if (!(await insightOpen(env, n.film_id))) refuse("Feedback has closed, so notes can't change now.");
  await env.DB.prepare('delete from insight_notes where id = ?1').bind(n.id).run();
  return json(true);
}

/** public.set_insight_config: a new numbered set of questions; its revision. Notes keep the set they answered. */
async function setInsightConfig(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request, 64 * 1024);
  if (!v.signedIn || !isId(params.id) || !(await env.DB.prepare('select 1 from films where id = ?1 and insight = 1 and (owner_id = ?2 or ?3 = 1)').bind(params.id, v.id, superAdminPasses(v) ? 1 : 0).first())) {
    refuse('Only the filmmaker changes the questions.');
  }
  const cfg = cleanInsightConfig(d.categories, d.questions);
  const next = Number((await env.DB.prepare('select coalesce(max(revision), 0) + 1 as n from insight_configs where film_id = ?1').bind(params.id).first()).n);
  const owner = (await env.DB.prepare('select owner_id from films where id = ?1').bind(params.id).first())?.owner_id;
  await env.DB.batch([
    env.DB.prepare('insert into insight_configs (id, film_id, revision, categories, questions, created_at) values (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(crypto.randomUUID(), params.id, next, JSON.stringify(cfg.categories), JSON.stringify(cfg.questions), nowIso()),
    // SA-001: the Super Admin changing a filmmaker's Rough Cut questions is logged.
    othersContentAudit(env, v.id, owner, 'content', "Changed the feedback questions on a member's Rough Cut", { kind: 'film', target: params.id, after: { revision: next } }),
  ].filter(Boolean));
  return json(next);
}

/** public.add_film_version: a new cut becomes the current version and the film's link; the version's id. */
async function addFilmVersion(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  const l = btrim(txt(d.label) ?? '');
  const u = btrim(txt(d.url) ?? '');
  const f = v.signedIn && isId(params.id)
    ? await env.DB.prepare("select id, kind from films where id = ?1 and insight = 1 and (owner_id = ?2 or ?3 = 1) and status <> 'withdrawn'").bind(params.id, v.id, superAdminPasses(v) ? 1 : 0).first() : null;
  if (!f) refuse('Only the filmmaker adds versions.');
  if (chars(l) < 1 || chars(l) > 30) refuse('Name the version in up to 30 characters, like V2.');
  if (await env.DB.prepare('select 1 from film_versions where film_id = ?1 and lower(label) = lower(?2)').bind(f.id, l).first()) refuse('That version name is taken.');
  if (!isReelLink(u)) refuse('Add a YouTube or Vimeo link. Films are shown from those sites, never uploaded here.');
  const minutes = intArg(d.minutes);
  if (minutes === undefined || (minutes !== null && (minutes < 1 || minutes > 300))) refuse('Runtime is 1 to 300 minutes.');
  await guardFilmModule(env, v, f.kind);
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare('update film_versions set is_current = 0 where film_id = ?1 and is_current = 1').bind(f.id),
    env.DB.prepare('insert into film_versions (id, film_id, label, video_url, runtime_seconds, is_current, created_at) values (?1, ?2, ?3, ?4, ?5, 1, ?6)')
      .bind(id, f.id, l, u, minutes === null ? null : minutes * 60, nowIso()),
    env.DB.prepare('update films set video_url = ?2, runtime_minutes = coalesce(?3, runtime_minutes) where id = ?1').bind(f.id, u, minutes),
    // SA-001: the Super Admin adding a version to someone else's Rough Cut is logged.
    othersContentAudit(env, v.id, (await env.DB.prepare('select owner_id from films where id = ?1').bind(f.id).first())?.owner_id, 'content',
      "Added a version to a member's Rough Cut", { kind: 'film', target: f.id, after: { label: l, url: u } }),
  ].filter(Boolean));
  return json(id);
}

/** public.moderate_insight_notes: every note on a film, for a moderator, with a line in the audit log. */
async function moderateInsightNotes(env, actor, params) {
  const v = await viewerOf(env, actor);
  if (!canModerate(v)) refuse('Only community moderators review notes.');
  if (!isId(params.id) || !(await env.DB.prepare('select 1 from films where id = ?1 and insight = 1').bind(params.id).first())) refuse("That film isn't here.");
  const res = await env.DB.batch([
    auditStatement(env, v.id, 'content', 'Opened the private notes on a film for moderation', { kind: 'film', target: params.id, after: {} }),
    env.DB.prepare('select * from insight_notes where film_id = ?1 order by created_at, rowid').bind(params.id),
  ]);
  const notes = res[1].results;
  // The cards come from profiles, which members may read anyway.
  const viewers = await cards(env, { id: v.id, demo: v.demo }, notes.map((n) => n.viewer_id));
  return json(notes.map((n) => noteRow(n, viewers.get(n.viewer_id) ?? null)));
}

/** public.hide_insight_note */
async function hideInsightNote(env, actor, params, request) {
  const v = await viewerOf(env, actor);
  const d = await readJson(request);
  if (!canModerate(v)) refuse('Only community moderators can hide notes.');
  const n = isId(params.id) ? await env.DB.prepare('select film_id from insight_notes where id = ?1').bind(params.id).first() : null;
  if (!n) refuse("That note isn't here.");
  const hidden = Boolean(d.hidden);
  await env.DB.batch([
    env.DB.prepare('update insight_notes set hidden_at = ?2 where id = ?1').bind(params.id, hidden ? nowIso() : null),
    auditStatement(env, v.id, 'content', hidden ? 'Hid a private film note' : 'Restored a private film note', { kind: 'film', target: n.film_id, after: {} }),
  ]);
  return json(true);
}

/**
 * private.forget_community_two (its films part), private.forget_insight_notes and private.forget_insight_views: what a
 * deleted account takes with it. For the account deletion batches (members.js deleteAccount, operations.js) to include.
 */
export function forgetFilmStatements(env, profileId) {
  return [
    env.DB.prepare('delete from film_feedback where author_id = ?1').bind(profileId),
    env.DB.prepare('delete from films where owner_id = ?1').bind(profileId),
    env.DB.prepare('delete from insight_notes where viewer_id = ?1').bind(profileId),
    env.DB.prepare('delete from insight_views where viewer_id = ?1').bind(profileId),
  ];
}

// Routes ---------------------------------------------------------------------------------------------------------------
// The switch that applies (rough_cuts or screening) follows each film's kind (private.film_module), so it's checked inside.

export const filmRoutes = [
  { method: 'GET', path: '/films', module: 'films', allow: anyone, handler: ({ env, actor, url }) => listFilms(env, actor, url) },
  { method: 'POST', path: '/films', module: 'films', allow: member, handler: ({ env, actor, request }) => run(() => submitFilm(env, actor, request)) },
  { method: 'GET', path: '/films/:id', module: 'films', allow: anyone, handler: ({ env, actor, params }) => getFilm(env, actor, params) },
  { method: 'GET', path: '/challenge-films/:id', module: 'films', allow: anyone, handler: ({ env, actor, params }) => challengeEntries(env, actor, params) },
  { method: 'POST', path: '/films/:id/review', module: 'screening', allow: member, handler: ({ env, actor, params, request }) => run(() => reviewFilm(env, actor, params, request)) },
  { method: 'POST', path: '/films/:id/withdraw', module: 'films', allow: member, handler: ({ env, actor, params }) => run(() => withdrawFilm(env, actor, params)) },
  { method: 'POST', path: '/films/:id/edit', module: 'films', allow: member, handler: ({ env, actor, params, request }) => run(() => updateFilm(env, actor, params, request)) },
  { method: 'GET', path: '/films/:id/feedback', module: 'films', allow: anyone, handler: ({ env, actor, params }) => listFeedback(env, actor, params) },
  { method: 'POST', path: '/films/:id/feedback', module: 'films', allow: member, handler: ({ env, actor, params, request }) => run(() => addFeedback(env, actor, params, request)) },
  { method: 'POST', path: '/film-feedback/:id/hide', module: 'films', allow: member, handler: ({ env, actor, params, request }) => run(() => hideFeedback(env, actor, params, request)) },
  { method: 'POST', path: '/films/:id/vote', module: 'screening', allow: member, handler: ({ env, actor, params, request }) => run(() => voteForFilm(env, actor, params, request)) },
  { method: 'POST', path: '/films/:id/awards', module: 'films', allow: member, handler: ({ env, actor, params, request }) => run(() => giveAward(env, actor, params, request)) },
  { method: 'POST', path: '/film-awards/:id/remove', module: 'films', allow: member, handler: ({ env, actor, params }) => run(() => removeAward(env, actor, params)) },
  { method: 'POST', path: '/insight-films', module: 'rough_cuts', allow: member, handler: ({ env, actor, request }) => run(() => submitInsightFilm(env, actor, request)) },
  { method: 'GET', path: '/films/:id/insight', module: 'rough_cuts', allow: anyone, handler: ({ env, actor, params }) => getInsightFilm(env, actor, params) },
  { method: 'GET', path: '/films/:id/insight/notes', module: 'rough_cuts', allow: anyone, handler: ({ env, actor, params }) => listInsightNotes(env, actor, params) },
  { method: 'POST', path: '/films/:id/insight/notes', module: 'rough_cuts', allow: member, handler: ({ env, actor, params, request }) => run(() => saveInsightNote(env, actor, params, request)) },
  { method: 'POST', path: '/films/:id/insight/viewed', module: 'rough_cuts', allow: member, handler: ({ env, actor, params, request }) => run(() => markInsightViewed(env, actor, params, request)) },
  { method: 'GET', path: '/films/:id/insight/views', module: 'rough_cuts', allow: member, handler: ({ env, actor, params }) => run(() => insightViewCounts(env, actor, params)) },
  { method: 'POST', path: '/films/:id/insight/config', module: 'rough_cuts', allow: member, handler: ({ env, actor, params, request }) => run(() => setInsightConfig(env, actor, params, request)) },
  { method: 'POST', path: '/films/:id/versions', module: 'rough_cuts', allow: member, handler: ({ env, actor, params, request }) => run(() => addFilmVersion(env, actor, params, request)) },
  { method: 'POST', path: '/films/:id/insight/moderate', module: 'rough_cuts', allow: member, handler: ({ env, actor, params }) => run(() => moderateInsightNotes(env, actor, params)) },
  { method: 'POST', path: '/insight-notes/:id/delete', module: 'rough_cuts', allow: member, handler: ({ env, actor, params }) => run(() => deleteInsightNote(env, actor, params)) },
  { method: 'POST', path: '/insight-notes/:id/hide', module: 'rough_cuts', allow: member, handler: ({ env, actor, params, request }) => run(() => hideInsightNote(env, actor, params, request)) },
];
