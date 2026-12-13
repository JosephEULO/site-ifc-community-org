// The distributor report card, the private SparkScore, member perks and the Demo content clean-up: part of pieces 9 and
// 10 of moving the app to Cloudflare. Each route stands in for the Supabase function or row rule named next to it
// (20261116233000_distributor_report_card.sql, 20261117800000_member_score.sql, 20261116234000_member_perks.sql,
// 20261117140000_safe_remove_demo.sql), with the same refusal words and the same row shapes that supabaseReportCard.ts,
// supabaseMemberScore.ts, supabasePerks.ts and supabaseDemo.ts map.
//
// Triggers: none of these tables had any on Supabase. The audit lines the functions wrote (write_audit_about and
// write_audit) are written here the same way. The tables' check rules that D1 doesn't keep (a company's kind and
// website, a review's year, a perk's code, link, description and place) are checked before writing, in Postgres's words.
//
// Demo content: on Supabase the demo rows came from a paste-in seed (scripts/demo/build_seed_sql.py from seed.json), not
// from the app. They are ordinary rows marked is_demo, so the data move brings them over with everything else and the
// Demo content switch shows or hides them here as it did there. No seeding route is added; see the report.
import { anyone, member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { Problems, btrim, chars } from '../rules/profile.js';
import { keepLuminary } from './badges.js';
import { gateOpen } from '../modules.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const parse = (s) => { if (s == null) return null; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return null; } };
/** Postgres left(): characters, not UTF-16 units. */
const left = (s, n) => [...String(s ?? '')].slice(0, n).join('');
/** jsonb ->>: the value as text, or null. */
const txt = (v) => (v === undefined || v === null ? null : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v));
/** An int argument to a Supabase function: a whole number, null, or the cast error. */
function intArg(v) {
  if (v === undefined || v === null) return null;
  if (Number.isInteger(v)) return v;
  if (typeof v === 'string' && /^\s*[+-]?\d+\s*$/.test(v)) return Number(v);
  refuse(`invalid input syntax for type integer: "${txt(v)}"`);
}
/** A boolean argument: true, false, null, or the cast error. */
function boolArg(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v;
  const s = String(txt(v)).trim().toLowerCase();
  if (['t', 'true', 'y', 'yes', 'on', '1'].includes(s)) return true;
  if (['f', 'false', 'n', 'no', 'off', '0'].includes(s)) return false;
  refuse(`invalid input syntax for type boolean: "${txt(v)}"`);
}
const checkRule = (table, name) => refuse(`new row for relation "${table}" violates check constraint "${name}"`);
const notNull = (table, col) => refuse(`null value in column "${col}" of relation "${table}" violates not-null constraint`);
/** round(100.0 * a / b) and round(sum / n, 1) for whole numbers, half away from zero like Postgres, without float error. */
const pct = (a, b) => Math.floor((200 * a + b) / (2 * b));
const avg1 = (sum, n) => Math.floor((20 * sum + n) / (2 * n)) / 10;

/** Who is asking, with what the access rules need. */
async function who(env, actor) {
  if (!actor.signedIn) return { id: null, signedIn: false, role: 'visitor', superAdmin: false, staffRole: false, active: false, isAi: false };
  const p = await env.DB.prepare('select deleted_at, trashed_at, is_ai from profiles where id = ?1').bind(actor.id).first();
  return {
    id: actor.id, signedIn: true, role: actor.role, superAdmin: actor.role === 'super_admin', staffRole: actor.role === 'moderator' || actor.role === 'super_admin',
    active: Boolean(p && !p.deleted_at && !p.trashed_at), isAi: p?.is_ai === 1,
  };
}
/** A module that is off unless its row says on (private.report_card_on, private.perks_on). */
const switchOn = async (env, id) => ((await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first())?.enabled ?? 0) === 1;
/** private.module_on: a missing row means on. */
const moduleOn = async (env, id) => ((await env.DB.prepare('select enabled from community_modules where id = ?1').bind(id).first())?.enabled ?? 1) === 1
  && (await gateOpen(env, id));

// The distributor report card -------------------------------------------------------------------------------------------

/** private.report_card_visible and private.report_card_staff, for one viewer. */
async function reportCardRules(env, actor) {
  const v = await who(env, actor);
  const on = await switchOn(env, 'distributor_report_card');
  return { v, on, visible: v.superAdmin || (on && v.signedIn && v.active), staff: v.superAdmin || (on && v.staffRole) };
}

/** reportCardAccess in supabaseReportCard.ts: what the module lets this viewer do, worked out from their real role. */
async function reportCardAccess({ env, actor }) {
  const v = await who(env, actor);
  const on = await switchOn(env, 'distributor_report_card');
  const visible = v.superAdmin || (on && v.signedIn);
  return json({ on, visible, canReview: visible && v.signedIn && !v.isAi, staff: v.superAdmin || (on && v.role === 'moderator'), superAdmin: v.superAdmin });
}

/** "the guide follows the module": the guide's text, or null. */
async function reportCardGuide({ env, actor }) {
  const { visible } = await reportCardRules(env, actor);
  if (!visible) return json(null);
  return json((await env.DB.prepare('select body from report_card_guide order by id desc limit 1').first())?.body ?? null);
}

/** public.report_card_companies_list: listings with their averages from reviews that aren't hidden, most reviewed first. */
async function reportCardCompanies({ env, actor }) {
  const { v, visible, staff } = await reportCardRules(env, actor);
  if (!visible) return json([]);
  const { results } = await env.DB.prepare(`select c.id, c.slug, c.name, c.kind, c.website, c.hidden,
      count(r.id) as n, coalesce(sum(r.stars), 0) as stars, coalesce(sum(r.transparency), 0) as transparency,
      coalesce(sum(case when r.paid_on_time <> 'not_applicable' then 1 else 0 end), 0) as owed,
      coalesce(sum(case when r.paid_on_time = 'yes' then 1 else 0 end), 0) as paid,
      coalesce(sum(case when r.would_work_again = 1 then 1 else 0 end), 0) as again,
      exists (select 1 from report_card_reviews m where m.company_id = c.id and m.author_id = ?1) as mine
    from report_card_companies c left join report_card_reviews r on r.company_id = c.id and r.hidden = 0
    where (c.hidden = 0 or ?2 = 1) group by c.id`).bind(v.id, staff ? 1 : 0).all();
  results.sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'en'));
  return json(results.map((r) => ({
    id: r.id, slug: r.slug, name: r.name, kind: r.kind, website: r.website, hidden: r.hidden === 1, review_count: r.n,
    avg_stars: r.n ? avg1(r.stars, r.n) : null, avg_transparency: r.n ? avg1(r.transparency, r.n) : null,
    paid_on_time_pct: r.owed ? pct(r.paid, r.owed) : null, would_work_again_pct: r.n ? pct(r.again, r.n) : null, my_review: r.mine === 1,
  })));
}

/** public.report_card_company_reviews: your own first, then newest; names hidden when the author asked (but not from the team). */
async function reportCardReviews({ env, actor, params }) {
  const { v, visible, staff } = await reportCardRules(env, actor);
  if (!visible) return json([]);
  const { results } = await env.DB.prepare(`select r.*, p.id as p_id, p.handle as p_handle, p.display_name as p_name, p.avatar as p_avatar
    from report_card_reviews r join report_card_companies c on c.id = r.company_id left join profiles p on p.id = r.author_id
    where r.company_id = ?1 and (c.hidden = 0 or ?3 = 1) and (r.hidden = 0 or r.author_id is ?2 or ?3 = 1)
    order by (r.author_id is ?2) desc, r.created_at desc`).bind(params.id, v.id, staff ? 1 : 0).all();
  return json(results.map((r) => {
    const mine = v.id !== null && r.author_id === v.id;
    const named = r.show_name === 1 || mine || staff;
    return {
      id: r.id, stars: r.stars, transparency: r.transparency, paid_on_time: r.paid_on_time, would_work_again: r.would_work_again === 1, body: r.body,
      year_worked: r.year_worked, show_name: r.show_name === 1, hidden: r.hidden === 1, hidden_reason: mine || staff ? r.hidden_reason : '',
      created_at: r.created_at, updated_at: r.updated_at, mine,
      author_id: named ? r.p_id : null, author_handle: named ? r.p_handle : null, author_name: named ? r.p_name : null, author_avatar: named ? parse(r.p_avatar) : null,
    };
  }));
}

const KINDS = ['distributor', 'festival', 'sales_agent', 'aggregator'];
const websiteOk = (w) => w === '' || (/^https?:\/\/[^\s]+$/.test(w) && chars(w) <= 300);

/** public.add_report_card_company: the listing's id (an existing one with the same name and kind, if there is one). */
async function addReportCardCompany({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    const { v, visible } = await reportCardRules(env, actor);
    if (!v.signedIn || !v.active || v.isAi) refuse('Sign in to add a company.');
    if (!visible) refuse("The report card isn't open right now.");
    const clean = btrim(txt(d.name) ?? '');
    const kind = txt(d.kind);
    if (chars(clean) < 2 || chars(clean) > 120) refuse('Give the company a name of 2 to 120 characters.');
    if (!KINDS.includes(kind)) refuse('Choose what kind of company it is.');
    const existing = await env.DB.prepare('select id from report_card_companies where lower(trim(name, \' \')) = ?1 and kind = ?2').bind(clean.toLowerCase(), kind).first();
    if (existing) return json(existing.id);
    const today = (await env.DB.prepare('select count(*) as v from report_card_companies where created_by = ?1 and created_at > ?2')
      .bind(v.id, new Date(Date.now() - 86400e3).toISOString()).first())?.v ?? 0;
    if (today >= 10) refuse("You've added ten companies today. Try again tomorrow.");
    const base = left(clean.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''), 80) || 'company';
    let candidate = base;
    for (let n = 2; await env.DB.prepare('select 1 from report_card_companies where slug = ?1').bind(candidate).first(); n++) candidate = `${base}-${n}`;
    const website = btrim(txt(d.website) ?? '');
    if (!websiteOk(website)) checkRule('report_card_companies', 'report_card_companies_website_check');
    const id = crypto.randomUUID();
    const now = nowIso();
    await env.DB.prepare('insert into report_card_companies (id, slug, name, kind, website, created_by, created_at, updated_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)')
      .bind(id, candidate, clean, kind, website, v.id, now).run();
    return json(id);
  });
}

/** public.save_report_card_review: one review per member and company; saving again changes it. Answers its id. */
async function saveReportCardReview({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    const { v, visible, staff } = await reportCardRules(env, actor);
    if (!v.signedIn || !v.active || v.isAi) refuse('Sign in to write a review.');
    if (!visible) refuse("The report card isn't open right now.");
    const company = txt(d.company);
    if (!(await env.DB.prepare('select 1 from report_card_companies where id = ?1 and (hidden = 0 or ?2 = 1)').bind(company, staff ? 1 : 0).first())) {
      refuse("That company isn't listed.");
    }
    const stars = intArg(d.stars);
    const transparency = intArg(d.transparency);
    const yearWorked = intArg(d.year_worked);
    const again = boolArg(d.would_work_again);
    const showName = boolArg(d.show_name);
    if ((stars !== null && (stars < 1 || stars > 5)) || (transparency !== null && (transparency < 1 || transparency > 5))) refuse('Give a rating from 1 to 5 stars.');
    const paid = txt(d.paid_on_time);
    if (paid !== null && !['yes', 'late', 'never', 'not_applicable'].includes(paid)) refuse('Say whether you were paid on time.');
    if (again === null) refuse('Say whether you would work with them again.');
    const body = btrim(txt(d.body) ?? '');
    if (chars(body) < 20 || chars(body) > 2000) refuse('Write a review of 20 to 2,000 characters.');
    if (stars === null) notNull('report_card_reviews', 'stars');
    if (transparency === null) notNull('report_card_reviews', 'transparency');
    if (paid === null) notNull('report_card_reviews', 'paid_on_time');
    if (yearWorked !== null && (yearWorked < 1950 || yearWorked > 2100)) checkRule('report_card_reviews', 'report_card_reviews_year_worked_check');
    const now = nowIso();
    const row = await env.DB.prepare(`insert into report_card_reviews (id, company_id, author_id, stars, transparency, paid_on_time, would_work_again, body, year_worked, show_name, created_at, updated_at)
      values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)
      on conflict (company_id, author_id) do update set stars = excluded.stars, transparency = excluded.transparency, paid_on_time = excluded.paid_on_time,
        would_work_again = excluded.would_work_again, body = excluded.body, year_worked = excluded.year_worked, show_name = excluded.show_name, updated_at = excluded.updated_at
      returning id`).bind(crypto.randomUUID(), company, v.id, stars, transparency, paid, again ? 1 : 0, body, yearWorked, showName === false ? 0 : 1, now).first();
    return json(row.id);
  });
}

/** public.delete_report_card_review: your own, or any for the team (audited when it isn't yours). */
async function deleteReportCardReview({ env, actor, params }) {
  return run(async () => {
    const { v, staff } = await reportCardRules(env, actor);
    const r = await env.DB.prepare('select id, author_id from report_card_reviews where id = ?1').bind(params.id).first();
    if (!r || (r.author_id !== v.id && !staff)) refuse('You can only delete your own review.');
    const out = [env.DB.prepare('delete from report_card_reviews where id = ?1').bind(r.id)];
    if (r.author_id !== v.id) out.push(auditStatement(env, v.id, 'site', 'Deleted a report card review', { kind: 'report_card_review', target: r.id }));
    await env.DB.batch(out);
    return json(null);
  });
}

/** public.set_report_card_review_hidden */
async function setReportCardReviewHidden({ env, actor, params, request }) {
  return run(async () => {
    const d = await readJson(request);
    const { v, staff } = await reportCardRules(env, actor);
    if (!staff) refuse('Only the team can hide reviews.');
    const r = await env.DB.prepare('select id from report_card_reviews where id = ?1').bind(params.id).first();
    if (!r) refuse("That review isn't here.");
    const hidden = boolArg(d.hidden) === true;
    const reason = left(btrim(txt(d.reason) ?? ''), 300);
    await env.DB.batch([
      env.DB.prepare('update report_card_reviews set hidden = ?2, hidden_reason = ?3, hidden_by = ?4 where id = ?1').bind(r.id, hidden ? 1 : 0, hidden ? reason : '', hidden ? v.id : null),
      auditStatement(env, v.id, 'site', hidden ? 'Hid a report card review' : 'Showed a report card review again', { kind: 'report_card_review', target: r.id, detail: reason || null }),
    ]);
    return json(null);
  });
}

/** public.update_report_card_company: the team's edit of a listing, audited with what it was and what it is. */
async function updateReportCardCompany({ env, actor, params, request }) {
  return run(async () => {
    const d = await readJson(request);
    const { v, staff } = await reportCardRules(env, actor);
    if (!staff) refuse('Only the team can edit listings.');
    const c = await env.DB.prepare('select id, name, kind, website, hidden from report_card_companies where id = ?1').bind(params.id).first();
    if (!c) refuse("That company isn't listed.");
    const clean = btrim(txt(d.name) ?? '');
    const kind = txt(d.kind);
    if (chars(clean) < 2 || chars(clean) > 120) refuse('Give the company a name of 2 to 120 characters.');
    if (await env.DB.prepare("select 1 from report_card_companies where id <> ?1 and lower(trim(name, ' ')) = ?2 and kind is ?3").bind(c.id, clean.toLowerCase(), kind).first()) {
      refuse('Another listing already has that name.');
    }
    const website = btrim(txt(d.website) ?? '');
    const hidden = boolArg(d.hidden) === true;
    if (kind === null) notNull('report_card_companies', 'kind');
    if (!KINDS.includes(kind)) checkRule('report_card_companies', 'report_card_companies_kind_check');
    if (!websiteOk(website)) checkRule('report_card_companies', 'report_card_companies_website_check');
    await env.DB.batch([
      env.DB.prepare('update report_card_companies set name = ?2, kind = ?3, website = ?4, hidden = ?5, updated_at = ?6 where id = ?1').bind(c.id, clean, kind, website, hidden ? 1 : 0, nowIso()),
      auditStatement(env, v.id, 'site', `Edited the report card listing ${clean}`, { kind: 'report_card_company', target: c.id,
        before: { name: c.name, kind: c.kind, website: c.website, hidden: c.hidden === 1 }, after: { name: clean, kind, website, hidden } }),
    ]);
    return json(null);
  });
}

/** public.save_report_card_guide */
async function saveReportCardGuide({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request, 64 * 1024);
    const { v, staff } = await reportCardRules(env, actor);
    if (!staff) refuse('Only the team can edit the distribution guide.');
    const body = txt(d.body) ?? '';
    if (chars(body) > 20000) refuse('Keep the guide to 20,000 characters.');
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare(`insert into report_card_guide (id, body, updated_by, updated_at) values (1, ?1, ?2, ?3)
        on conflict (id) do update set body = excluded.body, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).bind(btrim(body), v.id, now),
      auditStatement(env, v.id, 'site', 'Edited the distribution guide', { kind: 'report_card_guide', target: 'guide' }),
    ]);
    return json(null);
  });
}

// SparkScore (the private member score) -----------------------------------------------------------------------------------

/**
 * A member's SparkScore over the last 90 days, with the parts whose feature is on, or null for someone who doesn't count
 * (gone, trashed, AI or demo). Shared by GET /member-score and the Luminary badge (badges.js), so both use one rule.
 */
export async function computeMemberScore(env, me) {
  const p = await env.DB.prepare('select avatar, bio, location, deleted_at, trashed_at, is_ai, is_demo from profiles where id = ?1').bind(me).first();
  if (!p || p.deleted_at || p.trashed_at || p.is_ai === 1 || p.is_demo === 1) return null;
  const since = new Date(Date.now() - 90 * 86400e3).toISOString();
  /** private.counts_as_person, as SQL about the profile id in `col`. */
  const person = (col) => `exists (select 1 from profiles q where q.id = ${col} and q.deleted_at is null and q.trashed_at is null and q.is_ai = 0 and q.is_demo = 0)`;
  const count = async (sql) => (await env.DB.prepare(sql).bind(...(sql.includes('?2') ? [me, since] : [me])).first())?.v ?? 0;
  const [connectionsOn, projectsOn, memberProjectsOn, challengesOn, eventsOn] = await Promise.all(
    ['connections', 'projects', 'member_projects', 'challenges', 'events'].map((m) => moduleOn(env, m)));
  const engagementOn = (await env.DB.prepare("select enabled from community_modules where id = 'engagement_tracker'").first())?.enabled === 1
    && (await gateOpen(env, 'engagement_tracker'));
  const avatar = parse(p.avatar);
  const plan = [
    ['photo', true, async () => (avatar !== null ? 1 : 0), 3, 1],
    ['bio', true, async () => (btrim(p.bio ?? '') !== '' ? 1 : 0), 3, 1],
    ['role', true, async () => ((await count('select exists (select 1 from profile_roles where profile_id = ?1) as v')) ? 1 : 0), 2, 1],
    ['place', true, async () => (btrim(p.location ?? '') !== '' || (await count('select exists (select 1 from member_places where profile_id = ?1) as v')) ? 1 : 0), 2, 1],
    ['posts', true, () => count('select count(*) as v from posts where author_id = ?1 and hidden_at is null and trashed_at is null and created_at >= ?2'), 2, 5],
    ['answered', true, () => count(`select count(*) as v from posts x where x.author_id = ?1 and x.hidden_at is null and x.trashed_at is null and x.created_at >= ?2
      and (exists (select 1 from comments c where c.post_id = x.id and c.author_id <> ?1 and c.hidden_at is null and c.trashed_at is null and ${person('c.author_id')})
        or exists (select 1 from reactions r where r.post_id = x.id and r.profile_id <> ?1 and ${person('r.profile_id')}))`), 3, 5],
    ['comments', true, () => count(`select count(*) as v from comments c join posts x on x.id = c.post_id
      where c.author_id = ?1 and x.author_id <> ?1 and c.hidden_at is null and c.trashed_at is null and c.created_at >= ?2
        and x.hidden_at is null and x.trashed_at is null and ${person('x.author_id')}`), 1, 10],
    ['connections', connectionsOn, () => count(`select count(*) as v from connections c where c.status = 'accepted' and ?1 in (c.requester_id, c.addressee_id)
      and ${person('case when c.requester_id = ?1 then c.addressee_id else c.requester_id end')}`), 1, 10],
    ['projects_started', projectsOn && memberProjectsOn, () => count(`select count(*) as v from projects x
      where x.owner_id = ?1 and x.kind = 'project' and x.hidden_at is null and x.trashed_at is null and x.is_demo = 0`), 5, 2],
    ['projects_joined', projectsOn, () => count(`select count(*) as v from project_members m join projects x on x.id = m.project_id
      where m.profile_id = ?1 and x.owner_id is not ?1 and x.hidden_at is null and x.trashed_at is null and x.is_demo = 0`), 5, 2],
    ['challenge_entries', challengesOn, () => count('select count(*) as v from challenge_entries where entrant_id = ?1 and hidden = 0'), 5, 2],
    ['challenge_votes', challengesOn, () => count(`select count(*) as v from challenge_votes v join challenge_entries e on e.id = v.entry_id
      where v.voter_id = ?1 and e.hidden = 0 and ${person('e.entrant_id')}`), 1, 5],
    ['events', eventsOn, () => count(`select count(*) as v from event_rsvps r join events e on e.id = r.event_id
      where r.profile_id = ?1 and r.status = 'going' and r.created_at >= ?2 and e.trashed_at is null and e.is_demo = 0`), 2, 5],
    // Check-ins (Joey, Nov 30: "a new spark score category for check ins"): in-person events the member checked in to with
    // the Engagement Tracker. Only while that switch (a missing row is off) and Events are both on.
    ['check_ins', eventsOn && engagementOn, () => count(`select count(*) as v from event_checkins c join events e on e.id = c.event_id
      where c.profile_id = ?1 and c.checked_in_at >= ?2 and e.trashed_at is null and e.is_demo = 0`), 3, 5],
  ];
  const parts = [];
  let total = 0;
  let available = 0;
  for (const [key, shown, n, each, cap] of plan) {
    if (!shown) continue;
    const c = await n();
    const pts = Math.min(c, cap) * each;
    total += pts;
    available += cap * each;
    parts.push({ key, count: c, points: pts, max: cap * each });
  }
  return { score: available === 0 ? 0 : Math.floor((200 * total + available) / (2 * available)), parts, since };
}

/** public.my_member_score: the asker's own score over the last 90 days, with the parts whose feature is on. */
async function myMemberScore({ env, actor }) {
  return run(async () => {
    if (!actor.signedIn) refuse('permission denied for function my_member_score');
    if (!(await moduleOn(env, 'member_score'))) return json(null);
    const score = await computeMemberScore(env, actor.id);
    // The first time a member reaches 100, Luminary is theirs to keep (Joey, Nov 30), whether or not they open Your badges.
    // Not while a Super Admin is using View as, which changes nothing (Code check L1).
    if (score?.score === 100 && !actor.viewAs) await keepLuminary(env, actor.id);
    return json(score);
  });
}

// Member perks ----------------------------------------------------------------------------------------------------------------

/** private.perks_visible and private.perks_staff, for one viewer. */
async function perksRules(env, actor) {
  const v = await who(env, actor);
  const on = await switchOn(env, 'member_perks');
  return { v, on, visible: v.superAdmin || (on && v.signedIn && v.active), staff: v.superAdmin || (on && v.staffRole) };
}

/** perksAccess in supabasePerks.ts, from the asker's real role. */
async function perksAccess({ env, actor }) {
  const v = await who(env, actor);
  const on = await switchOn(env, 'member_perks');
  return json({ on, visible: v.superAdmin || (on && v.signedIn), staff: v.superAdmin || (on && v.role === 'moderator'), superAdmin: v.superAdmin });
}

const PERK_COLUMNS = 'id, title, partner, kind, description, code, link, location, expires_on, published, created_at';
const perkRow = (r) => ({ ...r, published: r.published === 1 });

/** "members see live perks; the team sees all": newest first. */
async function listPerks({ env, actor }) {
  const { visible, staff } = await perksRules(env, actor);
  if (!visible) return json([]);
  const today = nowIso().slice(0, 10);
  const { results } = await env.DB.prepare(`select ${PERK_COLUMNS} from member_perks
    where (published = 1 and (expires_on is null or expires_on >= ?1)) or ?2 = 1 order by created_at desc`).bind(today, staff ? 1 : 0).all();
  return json(results.map(perkRow));
}

const PERK_KINDS = ['local_business', 'gear', 'screening', 'software', 'other'];
/** A date argument: YYYY-MM-DD, null, or the cast error. */
function dateArg(v) {
  if (v === undefined || v === null) return null;
  const s = txt(v);
  const m = /^\s*(\d{4})-(\d{2})-(\d{2})\s*$/.exec(s);
  const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
  if (!d || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) refuse(`invalid input syntax for type date: "${s}"`);
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/** public.save_member_perk: adds a perk (perk null) or edits one. Only the team. Answers its id. */
async function savePerk({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    const expires = dateArg(d.expires_on);
    const published = boolArg(d.published);
    const { v, staff } = await perksRules(env, actor);
    if (!staff) refuse('Only the team can add or change perks.');
    const title = btrim(txt(d.title) ?? '');
    const partner = btrim(txt(d.partner) ?? '');
    const kind = txt(d.kind);
    const c = btrim(txt(d.code) ?? '');
    const l = btrim(txt(d.link) ?? '');
    const description = btrim(txt(d.description) ?? '');
    const location = btrim(txt(d.location) ?? '');
    if (chars(title) < 3 || chars(title) > 120) refuse('Give the perk a title of 3 to 120 characters.');
    if (chars(partner) < 2 || chars(partner) > 120) refuse('Name the business or partner (2 to 120 characters).');
    if (!PERK_KINDS.includes(kind)) refuse('Choose what kind of perk it is.');
    if (c === '' && l === '') refuse('Add a code, a link, or both.');
    if (l !== '' && !/^https?:\/\/[^\s]+$/.test(l)) refuse('Enter the link as a full address starting with https://');
    // The table's check rules, in the order Postgres checks them (by name).
    if (chars(c) > 60) checkRule('member_perks', 'member_perks_code_check');
    if (chars(description) > 2000) checkRule('member_perks', 'member_perks_description_check');
    if (chars(l) > 500) checkRule('member_perks', 'member_perks_link_check');
    if (chars(location) > 120) checkRule('member_perks', 'member_perks_location_check');
    const now = nowIso();
    const pub = published === false ? 0 : 1;
    if (d.perk == null) {
      const id = crypto.randomUUID();
      await env.DB.batch([
        env.DB.prepare(`insert into member_perks (id, title, partner, kind, description, code, link, location, expires_on, published, created_by, created_at, updated_at)
          values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)`).bind(id, title, partner, kind, description, c, l, location, expires, pub, v.id, now),
        auditStatement(env, v.id, 'site', `Added the perk ${title}`, { kind: 'member_perk', target: id }),
      ]);
      return json(id);
    }
    const id = txt(d.perk);
    if (!(await env.DB.prepare('select 1 from member_perks where id = ?1').bind(id).first())) refuse("That perk isn't here.");
    await env.DB.batch([
      env.DB.prepare(`update member_perks set title = ?2, partner = ?3, kind = ?4, description = ?5, code = ?6, link = ?7, location = ?8, expires_on = ?9,
        published = ?10, updated_at = ?11 where id = ?1`).bind(id, title, partner, kind, description, c, l, location, expires, pub, now),
      auditStatement(env, v.id, 'site', `Edited the perk ${title}`, { kind: 'member_perk', target: id }),
    ]);
    return json(id);
  });
}

/** public.delete_member_perk */
async function deletePerk({ env, actor, params }) {
  return run(async () => {
    const { v, staff } = await perksRules(env, actor);
    if (!staff) refuse('Only the team can remove perks.');
    const p = await env.DB.prepare('select title from member_perks where id = ?1').bind(params.id).first();
    if (!p) refuse("That perk isn't here.");
    await env.DB.batch([
      env.DB.prepare('delete from member_perks where id = ?1').bind(params.id),
      auditStatement(env, v.id, 'site', `Removed the perk ${p.title}`, { kind: 'member_perk', target: params.id }),
    ]);
    return json(null);
  });
}

// Demo content ----------------------------------------------------------------------------------------------------------------

/**
 * public.remove_demo_content: deletes every demo row for good and switches Demo content off. Real members' posts and
 * resources inside demo Spaces, and casting calls on demo projects, are kept (moved out); chats with demo people, RSVPs to
 * demo events and applications to demo casting calls go with them. Deleting the demo people's profiles takes their own
 * rows with them through the foreign keys, as deleting them from auth.users did on Supabase.
 */
async function removeDemoContent({ env, actor }) {
  return run(async () => {
    if (actor.role !== 'super_admin' || !actor.signedIn) refuse('Only the Super Admin can remove demo content.');
    const one = async (sql) => (await env.DB.prepare(sql).first())?.v ?? 0;
    const PEOPLE = 'select id from profiles where is_demo = 1';
    const SPACES = 'select id from spaces where is_demo = 1';
    const PROJECTS = 'select id from projects where is_demo = 1';
    const EVENTS = 'select id from events where is_demo = 1';
    const CALLS = `select id from casting_calls where is_demo = 1 or created_by in (${PEOPLE})`;
    const people = await one(`select count(*) as v from (${PEOPLE})`);
    const projects = await one(`select count(*) as v from (${PROJECTS})`);
    const spaces = await one(`select count(*) as v from (${SPACES})`);
    const events = await one(`select count(*) as v from (${EVENTS})`);
    const calls = await one(`select count(*) as v from (${CALLS})`);
    const challenges = await one('select count(*) as v from challenges where is_demo = 1');
    const keptPosts = await one(`select count(*) as v from posts where space_id in (${SPACES}) and author_id not in (${PEOPLE})`);
    const keptResources = await one(`select count(*) as v from resources where space_id in (${SPACES}) and (created_by is null or created_by not in (${PEOPLE}))`);
    const keptCalls = await one(`select count(*) as v from casting_calls where project_id in (${PROJECTS}) and id not in (${CALLS})`);
    const goneChats = await one(`select count(*) as v from conversations c where exists (select 1 from conversation_members m where m.conversation_id = c.id and m.profile_id in (${PEOPLE}))`);
    const goneRsvps = await one(`select count(*) as v from event_rsvps where event_id in (${EVENTS}) and profile_id not in (${PEOPLE})`);
    const goneApps = await one(`select count(*) as v from applications where casting_call_id in (${CALLS}) and (applicant_id is null or applicant_id not in (${PEOPLE}))`);
    const now = nowIso();
    const s = (sql) => env.DB.prepare(sql);
    // Each statement finds the demo rows by their own is_demo marks, which stay until the row itself goes.
    const P = `(${PEOPLE})`;
    await env.DB.batch([
      // Keep real members' work. A discussion needs a Space, so a moved discussion becomes an ordinary post.
      s(`update posts set space_id = null, category_id = null, visibility = 'members', kind = case when kind = 'discussion' then 'post' else kind end
        where space_id in (${SPACES}) and author_id not in ${P}`),
      s(`update resources set space_id = null where space_id in (${SPACES}) and (created_by is null or created_by not in ${P})`),
      s(`update casting_calls set project_id = null where project_id in (${PROJECTS}) and not (is_demo = 1 or created_by in ${P})`),
      // Moderation reports and real members' notices keep their history, no longer tied to the Space.
      s(`update reports set space_id = null where space_id in (${SPACES})`),
      s(`update notifications set space_id = null where space_id in (${SPACES}) and profile_id not in ${P}`),
      // Chats with demo people go first, whole conversations included.
      s(`delete from conversations where exists (select 1 from conversation_members m where m.conversation_id = conversations.id and m.profile_id in ${P})`),
      s(`delete from casting_calls where is_demo = 1 or created_by in ${P}`),
      s('delete from challenges where is_demo = 1'),
      s('delete from events where is_demo = 1'),
      s('delete from projects where is_demo = 1'),
      s('delete from spaces where is_demo = 1'),
      s('delete from profiles where is_demo = 1'),
      env.DB.prepare("insert into community_modules (id, enabled, updated_at) values ('demo_content', 0, ?1) on conflict (id) do update set enabled = 0, updated_at = excluded.updated_at").bind(now),
      auditStatement(env, actor.id, 'module', 'Removed demo content', { detail: `${people} people, ${projects} projects, ${spaces} Spaces, ${events} events, ${calls} casting calls, `
        + `${challenges} challenges. Kept real members' ${keptPosts} posts, ${keptResources} resources, ${keptCalls} casting calls. Removed with them: `
        + `${goneChats} chats with demo people, ${goneRsvps} RSVPs, ${goneApps} applications.` }),
    ]);
    return json({ people, projects, spaces, events, castingCalls: calls, challenges, keptPosts, keptResources, keptCastingCalls: keptCalls,
      removedChats: goneChats, removedRsvps: goneRsvps, removedApplications: goneApps });
  });
}

// Routes ------------------------------------------------------------------------------------------------------------

export const extrasRoutes = [
  { method: 'GET', path: '/report-card/access', module: 'distributor_report_card', allow: anyone, handler: reportCardAccess },
  { method: 'GET', path: '/report-card/guide', module: 'distributor_report_card', allow: anyone, handler: reportCardGuide },
  { method: 'POST', path: '/report-card/guide', module: 'distributor_report_card', allow: anyone, handler: saveReportCardGuide },
  { method: 'GET', path: '/report-card/companies', module: 'distributor_report_card', allow: anyone, handler: reportCardCompanies },
  { method: 'POST', path: '/report-card/companies', module: 'distributor_report_card', allow: anyone, handler: addReportCardCompany },
  { method: 'POST', path: '/report-card/companies/:id', module: 'distributor_report_card', allow: anyone, handler: updateReportCardCompany },
  { method: 'GET', path: '/report-card/companies/:id/reviews', module: 'distributor_report_card', allow: anyone, handler: reportCardReviews },
  { method: 'POST', path: '/report-card/reviews', module: 'distributor_report_card', allow: anyone, handler: saveReportCardReview },
  { method: 'POST', path: '/report-card/reviews/:id/delete', module: 'distributor_report_card', allow: anyone, handler: deleteReportCardReview },
  { method: 'POST', path: '/report-card/reviews/:id/hidden', module: 'distributor_report_card', allow: anyone, handler: setReportCardReviewHidden },
  { method: 'GET', path: '/member-score', module: 'member_score', allow: anyone, handler: myMemberScore },
  { method: 'GET', path: '/perks/access', module: 'member_perks', allow: anyone, handler: perksAccess },
  { method: 'GET', path: '/perks', module: 'member_perks', allow: anyone, handler: listPerks },
  { method: 'POST', path: '/perks', module: 'member_perks', allow: anyone, handler: savePerk },
  { method: 'POST', path: '/perks/:id/delete', module: 'member_perks', allow: anyone, handler: deletePerk },
  { method: 'POST', path: '/demo/remove', module: 'demo_content', allow: member, handler: removeDemoContent },
];
