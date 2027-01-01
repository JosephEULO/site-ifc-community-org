// Accounts, profiles, onboarding steps, settings and the member list: piece 1 of moving the app to Cloudflare.
// Each route stands in for the Supabase function or table read named next to it, with the same rules and words.
import { hiddenFrom, hideHibernatedSql } from './hibernation.js';
import { anyone, member } from '../policies.js';
import { isFoundingMemberRow } from './foundingMember.js';
import { REQUIRED_STEPS, profileRequiredOn } from './profileRequired.js';
import { autoPlace } from './chapters.js';
import { exportEngagement } from './engagement.js';
import { eraseStatements } from './operations.js';
import { json, readJson, HttpError, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { staffMayEditProfile } from '../policies.js';
import { tellPresence } from '../presence.js';
import { chatIconSettingOn, handleChoiceOn, memberNoticeEmailsOn, moduleOn } from '../modules.js';
import { LOOK_COLUMNS, lookJson, bannerBadgesJson } from './profileBanner.js';
import { PROFILE_COLUMNS, fromRow, rolesOf, loadProfileRow, demoOn, seesFullProfile, profileIsPublic, memberCards, locationFor } from '../profiles.js';
import {
  Problems, raiseProblems, btrim, plainLength, basicsProblems, bioProblems, pictureProblem, cleanLinks, linksProblems, cleanPortfolio,
  portfolioProblems, roleSelectionProblems, replaceRolesStatements, handleChangeProblems, handleLockedUntil, earlyHandleFixLeft, profileLayoutOk, profileCardOrderOk,
  ONBOARDING_STEPS, onboardingJson, jsonChanged,
} from '../rules/profile.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: message.split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const isUuid = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const staff = (actor) => actor.role === 'moderator' || actor.role === 'super_admin';

async function profileFor(env, id) {
  return env.DB.prepare(`select ${PROFILE_COLUMNS.join(', ')} from profiles where id = ?1`).bind(id).first();
}

/** private.can_edit_profile */
export async function canEditProfile(env, actor, target) {
  if (!actor.signedIn) return false;
  if (target === actor.id) return true;
  const p = await env.DB.prepare('select platform_role, deleted_at, is_ai from profiles where id = ?1').bind(target).first();
  if (!p || p.deleted_at || p.is_ai === 1) return false;
  // Staff edit members' profiles, never another member of staff's (Joey, Nov 27).
  return staffMayEditProfile(env, actor.role, target, p.platform_role);
}

async function rolesJson(env, id) {
  const rows = await env.DB.prepare('select role_id, rank, display_label from profile_roles where profile_id = ?1 order by rank').bind(id).all();
  return rows.results.map((r) => [r.role_id, r.rank, r.display_label]);
}

/** private.apply_handle_change, as statements. */
function handleChangeStatements(env, actor, target, { display_name: displayName, handle: oldHandle, handle_changed_at: changedAt }, next) {
  const now = nowIso();
  // A change of your own inside the 30 days only gets this far on the one early change (handleChangeProblems), so it's used now.
  const early = actor.role !== 'super_admin' && target === actor.id && handleLockedUntil(changedAt);
  return [
    env.DB.prepare('delete from private_handle_holds where handle = ?1 and profile_id = ?2').bind(next, target),
    env.DB.prepare(`insert into private_handle_holds (handle, profile_id, held_until) values (?1, ?2, ?3)
      on conflict (handle) do update set profile_id = excluded.profile_id, held_until = excluded.held_until`).bind(oldHandle.toLowerCase(), target, new Date(Date.now() + 90 * 86400e3).toISOString()),
    env.DB.prepare('update profiles set handle = ?2, handle_changed_at = ?3 where id = ?1').bind(target, next, now),
    ...(early ? [env.DB.prepare('update profiles set handle_early_fix_at = ?2 where id = ?1').bind(target, now)] : []),
    auditStatement(env, actor.id, 'member', target === actor.id ? `${displayName} changed their handle` : `Changed ${displayName}'s handle`,
      { detail: `@${oldHandle} → @${next}`, action: 'handle_change' }),
  ];
}

// The account and the signed-in viewer -------------------------------------------------------------------

async function account({ env, actor }) {
  const p = await env.DB.prepare('select id, email from profiles where id = ?1').bind(actor.id).first();
  const ways = await env.DB.prepare('select distinct provider from auth_identities where profile_id = ?1').bind(actor.id).all();
  const methods = ways.results.map((r) => r.provider);
  return json({ userId: p.id, email: p.email, emailConfirmed: true, methods: methods.length ? methods : ['email'] });
}

/** getSessionViewer: the member, their Spaces, where their Lab application stands and the Spaces they moderate. */
async function viewer({ env, actor }) {
  if (!actor.signedIn) return json({ profile: null });
  const profile = await loadProfileRow(env, actor, actor.id);
  if (!profile || profile.deleted_at) return json({ profile: null });
  const [spaces, lab, moderated] = await Promise.all([
    env.DB.prepare('select m.space_id, s.kind from space_members m left join spaces s on s.id = m.space_id where m.profile_id = ?1').bind(actor.id).all(),
    env.DB.prepare('select status from lab_applications where profile_id = ?1').bind(actor.id).first(),
    env.DB.prepare('select space_id from space_moderators where profile_id = ?1').bind(actor.id).all(),
  ]);
  return json({ profile, spaces: spaces.results, labStatus: lab?.status ?? null, moderatedSpaceIds: moderated.results.map((r) => r.space_id) });
}

async function getProfile({ env, actor, params }) {
  if (!isUuid(params.id)) return json({ error: 'not_found' }, 404);
  if (await hiddenFrom(env, actor, params.id)) return json({ error: 'not_found' }, 404);
  const row = await loadProfileRow(env, actor, params.id);
  return row ? json(row) : json({ error: 'not_found' }, 404);
}

// Profile saves --------------------------------------------------------------------------------------------

/** save_profile */
async function saveProfile({ env, request, actor }) {
  const body = await readJson(request, 256 * 1024);
  const profile = body.profile;
  const target = body.member ?? actor.id;
  return run(async () => {
    if (profile === null || typeof profile !== 'object' || Array.isArray(profile)) return fail('Nothing to save.');
    if (!isUuid(target) || !(await canEditProfile(env, actor, target))) return fail('You can only edit your own profile.', 403);
    const old = await profileFor(env, target);
    if (!old || old.deleted_at) return fail('Profile not found.', 404);
    const keep = (await rolesJson(env, target)).map((r) => r[0]);
    const oldRoles = await rolesJson(env, target);
    const nextHandle = btrim(profile.handle ?? old.handle).replace(/^@/, '');
    const oldPortfolio = JSON.parse(old.portfolio);
    const nextPortfolio = 'portfolio' in profile ? { ...oldPortfolio, ...(profile.portfolio ?? {}) } : oldPortfolio;
    const nextLinks = 'links' in profile ? cleanLinks(profile.links) : JSON.parse(old.links);
    const problems = [...linksProblems(nextLinks), ...portfolioProblems(nextPortfolio), ...basicsProblems(profile), ...bioProblems(profile.bio),
      ...(await roleSelectionProblems(env, profile.roles, keep))];
    if (typeof profile.openToCollaborate !== 'boolean') problems.push('Say whether you\'re open to collaborate.');
    const handleChanges = nextHandle !== old.handle;
    if (handleChanges) problems.push(...(await handleChangeProblems(env, actor, target, nextHandle)));
    raiseProblems(problems);

    const next = {
      display_name: btrim(profile.displayName), pronouns: btrim(profile.pronouns ?? '') || null, location: btrim(profile.location),
      bio: btrim(profile.bio ?? ''), open_to_collaborate: profile.openToCollaborate, links: nextLinks, portfolio: cleanPortfolio(nextPortfolio),
      // The banner's title (migrations/0038): kept as it is unless this save sends one; empty clears it.
      title: 'title' in profile ? btrim(profile.title ?? '') || null : old.title ?? null,
    };
    const stmts = [];
    if (handleChanges) stmts.push(...handleChangeStatements(env, actor, target, old, nextHandle));
    stmts.push(env.DB.prepare('update profiles set display_name = ?2, pronouns = ?3, location = ?4, bio = ?5, open_to_collaborate = ?6, links = ?7, portfolio = ?8, updated_at = ?9, title = ?10 where id = ?1')
      .bind(target, next.display_name, next.pronouns, next.location, next.bio, next.open_to_collaborate ? 1 : 0, JSON.stringify(next.links), JSON.stringify(next.portfolio), nowIso(), next.title));
    stmts.push(...replaceRolesStatements(env, target, profile.roles));

    // A moderator or the Super Admin editing someone else's profile is logged with what changed (Joey, 2026-11-14).
    if (target !== actor.id) {
      const newRoles = profile.roles.map((e) => [e.roleId, e.rank, typeof e.displayLabel === 'string' ? e.displayLabel : null]).sort((a, b) => a[1] - b[1]);
      const before = { displayName: old.display_name, handle: old.handle, pronouns: old.pronouns, title: old.title ?? null, location: old.location, bio: old.bio,
        openToCollaborate: old.open_to_collaborate === 1, links: JSON.parse(old.links), portfolio: oldPortfolio, roles: oldRoles };
      const after = { displayName: next.display_name, handle: nextHandle, pronouns: next.pronouns, title: next.title, location: next.location, bio: next.bio,
        openToCollaborate: next.open_to_collaborate, links: next.links, portfolio: next.portfolio, roles: newRoles };
      const names = { displayName: 'name', handle: 'handle', pronouns: 'pronouns', title: 'title', location: 'location', bio: 'bio', openToCollaborate: 'open to collaborate', links: 'links', portfolio: 'portfolio', roles: 'roles' };
      const changed = Object.keys(names).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k])).map((k) => names[k]);
      if (changed.length) {
        stmts.push(auditStatement(env, actor.id, 'member', `Edited ${old.display_name}'s profile`, { kind: 'member', target,
          before: jsonChanged(before, after), after: jsonChanged(after, before), detail: `Changed the ${changed.join(', ')}`, action: 'profile_edit' }));
      }
    }
    await env.DB.batch(stmts);
    return json(await loadProfileRow(env, actor, target));
  });
}

/** change_handle */
async function changeHandle({ env, request, actor }) {
  const body = await readJson(request);
  const target = body.member ?? actor.id;
  const next = btrim(body.handle ?? '').replace(/^@/, '');
  return run(async () => {
    if (!isUuid(target) || !(await canEditProfile(env, actor, target))) return fail('You can only change your own handle.', 403);
    const old = await profileFor(env, target);
    if (!old || old.deleted_at) return fail('Profile not found.', 404);
    if (next === old.handle) return fail('That is already your handle.');
    raiseProblems(await handleChangeProblems(env, actor, target, next));
    await env.DB.batch(handleChangeStatements(env, actor, target, old, next));
    return json(await loadProfileRow(env, actor, target));
  });
}

/**
 * GET /profile/handle-rules (handle_choice, FOUNDER-001): what this member may do with their handle right now.
 * choose: pick it in the setup steps, once, while the setup is unfinished and the handle has never changed.
 * earlyFix: the one change inside the 30 days is still theirs.
 */
async function handleRules({ env, actor }) {
  if (!(await handleChoiceOn(env))) return json({ choose: false, earlyFix: false });
  const p = await env.DB.prepare('select onboarding_finished_at, handle_changed_at, handle_early_fix_at from profiles where id = ?1').bind(actor.id).first();
  return json({ choose: Boolean(p) && !p.onboarding_finished_at && !p.handle_changed_at, earlyFix: Boolean(p) && !p.handle_early_fix_at });
}

/** One of the three small staff-logged saves: skills, card order, layout. */
async function smallSave(env, actor, target, { column, value, sameAs, refused, audit }) {
  if (!isUuid(target)) return fail('Profile not found.', 404);
  const old = await env.DB.prepare(`select display_name, ${column} as v, deleted_at from profiles where id = ?1`).bind(target).first();
  if (!old || old.deleted_at) return fail('Profile not found.', 404);
  if (!(await canEditProfile(env, actor, target))) return fail(refused, 403);
  const oldValue = JSON.parse(old.v);
  if (sameAs(oldValue, value)) return json({ ok: true });
  const stmts = [env.DB.prepare(`update profiles set ${column} = ?2, updated_at = ?3 where id = ?1`).bind(target, JSON.stringify(value), nowIso())];
  if (target !== actor.id) {
    stmts.push(auditStatement(env, actor.id, 'member', `Edited ${old.display_name}'s profile`, { kind: 'member', target,
      before: { [column]: oldValue }, after: { [column]: value }, detail: audit, action: 'profile_edit' }));
  }
  await env.DB.batch(stmts);
  return json({ ok: true });
}
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** save_profile_skills: trimmed, spaces squeezed, empties and repeats (ignoring case) dropped, order kept. */
async function saveSkills({ env, request, actor }) {
  const body = await readJson(request);
  const seen = new Set();
  const tidy = [];
  for (const x of Array.isArray(body.skills) ? body.skills : []) {
    const s = btrim(String(x)).replace(/\s+/g, ' ');
    if (s && !seen.has(s.toLowerCase())) { seen.add(s.toLowerCase()); tidy.push(s); }
  }
  if (tidy.length > 25) return fail('Up to 25 skills.');
  if (tidy.some((s) => [...s].length > 40)) return fail('Each skill can be up to 40 characters.');
  return smallSave(env, actor, body.member, { column: 'skills', value: tidy, sameAs: sameJson, refused: 'You can only change your own skills.', audit: 'Changed their skills' });
}

/** save_profile_card_order */
async function saveCardOrder({ env, request, actor }) {
  const body = await readJson(request);
  if (body.cards === null || body.cards === undefined || !profileCardOrderOk(body.cards)) return fail('Every card has to appear once. Reload and try again.');
  return smallSave(env, actor, body.member, { column: 'card_order', value: body.cards, sameAs: sameJson, refused: 'You can only arrange your own profile.', audit: 'Changed the card order' });
}

/** save_profile_layout */
async function saveLayout({ env, request, actor }) {
  const body = await readJson(request);
  const l = body.layout;
  if (!l || !profileLayoutOk(l) || Object.keys(l).length === 0) return fail('Every section has to appear once. Reload and try again.');
  return smallSave(env, actor, body.member, { column: 'layout', value: l, sameAs: sameJson, refused: 'You can only arrange your own profile.', audit: 'Changed the section layout' });
}

// Profile pages and the member list ------------------------------------------------------------------------

/** resolve_handle: a current handle, or one that moved within the last 90 days. */
async function resolveHandle(env, h) {
  const p = await env.DB.prepare('select handle from profiles where handle = ?1 collate nocase and deleted_at is null and trashed_at is null').bind(h).first();
  if (p) return p.handle;
  const held = await env.DB.prepare(`select p.handle from private_handle_holds x join profiles p on p.id = x.profile_id
    where x.handle = ?1 and x.held_until > ?2 and p.deleted_at is null and p.trashed_at is null`).bind(h.toLowerCase(), nowIso()).first();
  return held?.handle ?? null;
}

/** profile_page */
async function profilePage({ env, actor, params }) {
  const current = await resolveHandle(env, params.handle.replace(/^@/, ''));
  if (!current) return json(null);
  const p = await env.DB.prepare(`select ${PROFILE_COLUMNS.join(', ')}, ${LOOK_COLUMNS.join(', ')} from profiles where handle = ?1 collate nocase and deleted_at is null and trashed_at is null`).bind(current).first();
  if (!p || (p.is_demo === 1 && !(await demoOn(env)))) return json(null);
  if (await hiddenFrom(env, actor, p.id)) return json(null);
  const full = await seesFullProfile(env, actor, p.id);
  const roles = (await rolesOf(env, [p.id])).get(p.id);
  const r = fromRow(p);
  const card = { id: r.id, handle: r.handle, display_name: r.display_name, avatar: r.avatar, platform_role: r.platform_role, profile_roles: roles };
  const profile = full ? { ...card, pronouns: r.pronouns, title: r.title ?? null, member_since_year: p.member_since_year ?? null, location: await locationFor(env, actor, p), bio: r.bio, banner: r.banner, show_avatar: r.show_avatar,
    open_to_collaborate: r.open_to_collaborate, links: r.links, portfolio: r.portfolio, layout: r.layout, skills: r.skills,
    handle_changed_at: r.handle_changed_at, created_at: r.created_at, is_ai: r.is_ai, ai_tag: r.ai_tag, is_demo: r.is_demo,
    // Room moderators' profiles are protected from other staff, so the app can hide Edit for them (Joey, Nov 27).
    moderates_room: Boolean(await env.DB.prepare('select 1 from space_moderators where profile_id = ?1 limit 1').bind(p.id).first()),
    // Profile banner v2 (migrations/0038): the crop and overlay, and the badges the banner may show.
    banner_look: lookJson(p), banner_badges: await bannerBadgesJson(env, p.id, p.featured_badge),
    // The Founding Member badge (founding_member_badge): only while its switch is on.
    ...((await isFoundingMemberRow(env, p)) ? { founding_member: true } : {}) } : card;
  return json({ full, membersOnly: !(await profileIsPublic(env, p.id)), profile });
}

/** find_members, without the Space filter (that comes with the Spaces piece). 500 a page, ordered by name. */
async function findMembers({ env, request, actor }) {
  const b = await readJson(request);
  if (b.space) return json({ error: 'not_on_cloudflare_yet' }, 501);
  if (!(await moduleOn(env, 'members'))) return json([]);
  const q = btrim(b.query ?? '').toLowerCase();
  const sk = btrim(b.skill ?? '').toLowerCase();
  const skip = Math.max(0, Math.min(Number(b.skip) || 0, 100000));
  const demo = await demoOn(env);
  const awake = await hideHibernatedSql(env, actor, 'profiles');
  // The people, their roles, who is public and who hides their location: four reads in one trip to the database.
  const [peopleRows, roleRowsRes, publicRows, hiddenRows] = await env.DB.batch([
    env.DB.prepare(`select ${PROFILE_COLUMNS.join(', ')} from profiles where deleted_at is null and trashed_at is null
    and (is_ai = 0 or is_demo = 1) and (is_demo = 0 or ?1)${awake} order by display_name, handle`).bind(demo ? 1 : 0),
    env.DB.prepare(`select pr.profile_id, pr.rank, pr.display_label, r.id, r.label, r.category_id, r.department_id, r.aliases, r.display_labels, c.label as category_label
    from profile_roles pr join roles r on r.id = pr.role_id left join role_categories c on c.id = r.category_id`),
    env.DB.prepare("select profile_id from account_settings where profile_visible_to = 'everyone'"),
    env.DB.prepare('select profile_id from account_settings where show_location = 0'),
  ]);
  const people = peopleRows.results;
  const roleRows = roleRowsRes.results;
  const byPerson = new Map();
  for (const r of roleRows) { if (!byPerson.has(r.profile_id)) byPerson.set(r.profile_id, []); byPerson.get(r.profile_id).push(r); }
  const publicIds = new Set(publicRows.results.map((r) => r.profile_id));
  const full = (id) => actor.signedIn || publicIds.has(id);
  // The location is matched only where this viewer would see it (locationFor): signed in, and their own, staff, or a
  // member who hasn't hidden it. Stricter than find_members, which matched hidden locations too.
  const hiddenLocation = new Set(hiddenRows.results.map((r) => r.profile_id));
  const showsLocation = (id) => actor.signedIn && (staff(actor) || id === actor.id || !hiddenLocation.has(id));
  const has = (s) => String(s ?? '').toLowerCase().includes(q);
  const wanted = people.filter((p) => {
    const roles = (byPerson.get(p.id) ?? []).filter((r) => !b.primary_only || r.rank === 1);
    if ((b.role || b.category || b.department) && !roles.some((r) => (!b.role || r.id === b.role) && (!b.category || r.category_id === b.category) && (!b.department || r.department_id === b.department))) return false;
    const skills = JSON.parse(p.skills || '[]');
    if (q && !(has(p.display_name) || has(p.handle) || (showsLocation(p.id) && has(p.location)) || (full(p.id) && skills.some(has))
      || roles.some((r) => has(r.label) || has(r.category_label) || has(r.display_label) || [...JSON.parse(r.aliases || '[]'), ...JSON.parse(r.display_labels || '[]')].some(has)))) return false;
    if (sk && !(full(p.id) && skills.some((s) => s.toLowerCase().includes(sk)))) return false;
    return true;
  }).slice(skip, skip + 500);
  const roles = await rolesOf(env, wanted.map((p) => p.id));
  return json(await memberCards(env, actor, wanted, roles));
}

/**
 * getMembersByIds: author cards (id, handle, name, picture, level, AI flags, roles), which visitors may read too.
 * hide_blocked: true (BLOCKS-001) leaves out everyone who has a block with the signed-in member, whoever made it, exactly as
 * an unknown id is left out. Only a member has blocks to check, so a visitor or an ended session is asked to sign in rather
 * than given the whole list. Any other value, or none, is the plain answer.
 */
async function membersByIds({ env, request, actor }) {
  const b = await readJson(request);
  const hideBlocked = b.hide_blocked === true;
  if (hideBlocked && !actor.signedIn) return json({ error: actor.sessionExpired ? 'session_expired' : 'sign_in_needed' }, 401);
  const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).filter(isUuid))].slice(0, 500);
  if (!ids.length) return json([]);
  const demo = await demoOn(env);
  const rows = [];
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const me = '?' + (chunk.length + 1);
    const noBlock = hideBlocked ? ` and not exists (select 1 from member_blocks x where (x.blocker_id = ${me} and x.blocked_id = profiles.id) or (x.blocker_id = profiles.id and x.blocked_id = ${me}))` : '';
    rows.push(...(await env.DB.prepare(`select id, handle, display_name, avatar, platform_role, is_ai, ai_tag, is_demo, trashed_at from profiles where id in (${chunk.map((_, k) => '?' + (k + 1)).join(',')})${noBlock}`)
      .bind(...chunk, ...(hideBlocked ? [actor.id] : [])).all()).results);
  }
  const visible = rows.filter((r) => (!r.trashed_at || r.id === actor.id) && (r.is_demo === 0 || demo));
  const roles = await rolesOf(env, visible.map((r) => r.id));
  return json(visible.map((r) => ({ id: r.id, handle: r.handle, display_name: r.display_name, avatar: r.avatar ? JSON.parse(r.avatar) : null,
    platform_role: r.platform_role, is_ai: r.is_ai === 1, ai_tag: r.ai_tag === 1, profile_roles: roles.get(r.id) })));
}

// Onboarding -----------------------------------------------------------------------------------------------

async function getOnboarding({ env, actor }) {
  const p = await env.DB.prepare('select onboarding_done, onboarding_skipped, onboarding_finished_at, deleted_at from profiles where id = ?1').bind(actor.id).first();
  if (!p || p.deleted_at) return fail('Sign in to set up your profile.', 401);
  return json(onboardingJson(p));
}

/** save_onboarding_step */
async function saveOnboardingStep({ env, request, actor }) {
  const b = await readJson(request, 64 * 1024);
  const step = b.step;
  const d = b.data ?? {};
  return run(async () => {
    const p = await env.DB.prepare('select onboarding_done, onboarding_skipped, onboarding_finished_at, deleted_at from profiles where id = ?1').bind(actor.id).first();
    if (!p || p.deleted_at) return fail('Profile not found.', 404);
    if (!ONBOARDING_STEPS.includes(step)) return fail('That setup step doesn\'t exist.');
    let done = JSON.parse(p.onboarding_done); let skipped = JSON.parse(p.onboarding_skipped);
    const stmts = [];
    if (b.skip) {
      // Required profile (profile_required): the photo, name and place, roles and bio can't be skipped while it's on.
      if (REQUIRED_STEPS.includes(step) && (await profileRequiredOn(env))) return fail('This step is required to join the community. Fill it in to continue.');
      if (!done.includes(step)) skipped = [...skipped.filter((s) => s !== step), step];
    } else {
      if (d === null || typeof d !== 'object' || Array.isArray(d)) return fail('Nothing to save.');
      const set = (sql, ...v) => stmts.push(env.DB.prepare(`update profiles set ${sql} where id = ?1`).bind(actor.id, ...v));
      if (step === 'photo') {
        if (d.avatar === undefined || d.avatar === null) return fail('Choose a photo, or skip this step.');
        raiseProblems([pictureProblem(d.avatar)].filter(Boolean));
        set('avatar = ?2', JSON.stringify(d.avatar));
      } else if (step === 'cover') {
        if (d.banner === undefined || d.banner === null) return fail('Choose a cover image, or skip this step.');
        raiseProblems([pictureProblem(d.banner)].filter(Boolean));
        set('banner = ?2', JSON.stringify(d.banner));
      } else if (step === 'basics') {
        // Choosing a handle (handle_choice, FOUNDER-001): the same rules and records as a change in Settings, so it starts the 30 days.
        const wanted = typeof d.handle === 'string' && (await handleChoiceOn(env)) ? btrim(d.handle).replace(/^@/, '') : null;
        const old = wanted === null ? null : await profileFor(env, actor.id);
        const picks = old && wanted !== old.handle;
        const late = picks && (p.onboarding_finished_at || old.handle_changed_at);
        raiseProblems([...basicsProblems(d), ...(late ? ['You can change your handle in Settings.'] : picks ? await handleChangeProblems(env, actor, actor.id, wanted) : [])]);
        if (picks) stmts.push(...handleChangeStatements(env, actor, actor.id, old, wanted));
        set('display_name = ?2, location = ?3, pronouns = ?4', btrim(d.displayName), btrim(d.location), btrim(d.pronouns ?? '') || null);
      } else if (step === 'roles') {
        const keep = (await rolesJson(env, actor.id)).map((r) => r[0]);
        raiseProblems(await roleSelectionProblems(env, d.roles, keep));
        stmts.push(...replaceRolesStatements(env, actor.id, d.roles));
      } else if (step === 'bio') {
        if (plainLength(d.bio) === 0) return fail('Write a line or two, or skip this step.');
        if ('openToCollaborate' in d && typeof d.openToCollaborate !== 'boolean') return fail('Say whether you\'re open to collaborate.');
        raiseProblems(bioProblems(d.bio));
        if (typeof d.openToCollaborate === 'boolean') set('bio = ?2, open_to_collaborate = ?3', btrim(d.bio), d.openToCollaborate ? 1 : 0);
        else set('bio = ?2', btrim(d.bio));
      }
      done = [...done.filter((s) => s !== step), step];
      skipped = skipped.filter((s) => s !== step);
    }
    const finished = p.onboarding_finished_at ?? (ONBOARDING_STEPS.every((s) => done.includes(s) || skipped.includes(s)) ? nowIso() : null);
    stmts.push(env.DB.prepare('update profiles set onboarding_done = ?2, onboarding_skipped = ?3, onboarding_finished_at = ?4, updated_at = ?5 where id = ?1')
      .bind(actor.id, JSON.stringify(done), JSON.stringify(skipped), finished, nowIso()));
    await env.DB.batch(stmts);
    // Sign-up just finished: chapter auto-join, when the member already gave their place (switch chapter_auto_join).
    if (finished && !p.onboarding_finished_at) await autoPlace(env, actor.id);
    return json(onboardingJson({ onboarding_done: JSON.stringify(done), onboarding_skipped: JSON.stringify(skipped), onboarding_finished_at: finished }));
  });
}

// Settings -------------------------------------------------------------------------------------------------

const SETTINGS_BOOL = ['notify_mentions', 'notify_comments', 'notify_events', 'notify_space_activity', 'show_location', 'show_online', 'notify_messages', 'notify_live', 'guide_mention', 'guide_introduce', 'guide_message', 'guide_email', 'chat_icon_messages_only'];
// Accent colours (Joey, 2026-11-27; migration 0012_member_accent): the same list as src/core/settings/accentColors.ts.
const ACCENTS = ['gold', 'amber', 'rose', 'violet', 'blue', 'cyan', 'emerald', 'silver'];
const SETTINGS_TEXT = { accent: ACCENTS, theme: ['dark', 'light', 'system'], email_digest: ['off', 'daily', 'weekly'], email_notices: ['all', 'no_likes', 'off'], profile_visible_to: ['everyone', 'members'], who_can_tag: ['everyone', 'shared', 'nobody'], who_can_message: ['everyone', 'shared', 'nobody'] };
// Members can change these; the guide columns stay as they are (20261115130000_guide_always_on).
const SETTINGS_EDITABLE = ['theme', 'accent', 'notify_mentions', 'notify_comments', 'notify_events', 'notify_space_activity', 'email_digest', 'profile_visible_to', 'who_can_tag', 'who_can_message', 'show_location', 'show_online', 'notify_messages', 'notify_live'];
const settingsOut = (r) => { const o = { ...r }; delete o.profile_id; for (const k of SETTINGS_BOOL) if (k in o) o[k] = o[k] === 1; return o; };

async function getSettings({ env, actor }) {
  const r = await env.DB.prepare('select * from account_settings where profile_id = ?1').bind(actor.id).first();
  return json(r ? settingsOut(r) : null);
}

/** The account_settings update the app made directly ("change your own settings"). */
async function saveSettings({ env, request, actor }) {
  const b = await readJson(request);
  const sets = []; const vals = [];
  // The chat button setting (chat_icon_setting, FOUNDER-001) is saved only while its switch is on; before its migration
  // there is no column, and an unknown column would refuse every settings save.
  const editable = 'chat_icon_messages_only' in b && (await chatIconSettingOn(env)) ? [...SETTINGS_EDITABLE, 'chat_icon_messages_only'] : [...SETTINGS_EDITABLE];
  // The same for "Email me when someone reaches out" (member_notice_emails, NOTICE-001, migration 0079).
  if ('email_notices' in b && (await memberNoticeEmailsOn(env))) editable.push('email_notices');
  for (const k of editable) {
    if (!(k in b)) continue;
    const v = b[k];
    if (SETTINGS_BOOL.includes(k)) { if (typeof v !== 'boolean') return fail('Your settings could not be saved.'); vals.push(v ? 1 : 0); }
    else { if (typeof v !== 'string' || (SETTINGS_TEXT[k] && !SETTINGS_TEXT[k].includes(v))) return fail('Your settings could not be saved.'); vals.push(v); }
    sets.push(`${k} = ?${vals.length + 1}`);
  }
  if (!sets.length) return fail('Nothing to save.');
  await env.DB.prepare(`update account_settings set ${sets.join(', ')}, updated_at = '${nowIso()}' where profile_id = ?1`).bind(actor.id, ...vals).run();
  const r = await env.DB.prepare('select * from account_settings where profile_id = ?1').bind(actor.id).first();
  if (r && 'show_online' in b) await tellPresence(env, actor.id, r.show_online === 1);
  return r ? json(settingsOut(r)) : fail('Your settings could not be saved.');
}

// Your data ------------------------------------------------------------------------------------------------

const allRows = async (env, sql, ...v) => (await env.DB.prepare(sql).bind(...v).all()).results;

/** export_my_data, my_guide_log and my_guide_chats in one download. */
async function exportData({ env, actor }) {
  const me = actor.id;
  const p = await env.DB.prepare('select * from profiles where id = ?1').bind(me).first();
  if (!p) return fail('Profile not found.', 404);
  const settings = await env.DB.prepare('select * from account_settings where profile_id = ?1').bind(me).first();
  const app = await env.DB.prepare('select * from lab_applications where profile_id = ?1').bind(me).first();
  const profile = fromRow({ ...p }); delete profile.email;
  const out = {
    format: 'Indie Film Collective data export, version 1',
    exportedAt: nowIso(),
    account: { id: p.id, email: p.email, createdAt: p.created_at },
    profile,
    roles: (await allRows(env, 'select pr.role_id, r.label, pr.rank, pr.display_label from profile_roles pr join roles r on r.id = pr.role_id where pr.profile_id = ?1 order by pr.rank', me))
      .map((r) => ({ roleId: r.role_id, role: r.label, rank: r.rank, displayLabel: r.display_label })),
    reels: (await allRows(env, 'select * from profile_reels where profile_id = ?1 order by section, position', me)).map(({ profile_id, ...x }) => x),
    settings: settings ? settingsOut(settings) : null,
    onboarding: onboardingJson(p),
    previousHandles: (await allRows(env, 'select handle, held_until from private_handle_holds where profile_id = ?1', me)).map((h) => ({ handle: h.handle, heldUntil: h.held_until })),
    spaces: (await allRows(env, `select sp.name, sp.slug, m.joined_at, exists (select 1 from space_moderators sm where sm.space_id = m.space_id and sm.profile_id = ?1) as moderator
      from space_members m join spaces sp on sp.id = m.space_id where m.profile_id = ?1 order by m.joined_at`, me)).map((s) => ({ space: s.name, slug: s.slug, joinedAt: s.joined_at, moderator: s.moderator === 1 })),
    posts: (await allRows(env, 'select x.id, sp.name as space, x.visibility, x.body, x.media, x.created_at, x.edited_at, x.hidden_at from posts x left join spaces sp on sp.id = x.space_id where x.author_id = ?1 order by x.created_at', me))
      .map((x) => ({ id: x.id, space: x.space, visibility: x.visibility, body: x.body, media: x.media ? JSON.parse(x.media) : null, createdAt: x.created_at, editedAt: x.edited_at, hiddenAt: x.hidden_at })),
    comments: (await allRows(env, 'select id, post_id, body, created_at, edited_at, hidden_at from comments where author_id = ?1 order by created_at', me))
      .map((c) => ({ id: c.id, postId: c.post_id, body: c.body, createdAt: c.created_at, editedAt: c.edited_at, hiddenAt: c.hidden_at })),
    reactions: (await allRows(env, 'select post_id, kind, created_at from reactions where profile_id = ?1 order by created_at', me)).map((r) => ({ postId: r.post_id, kind: r.kind, at: r.created_at })),
    labApplication: app ? { status: app.status, answers: JSON.parse(app.answers || '{}'), reviewerMessage: app.reviewer_message, submittedAt: app.submitted_at, updatedAt: app.updated_at,
      history: (await allRows(env, 'select action, at, note from lab_application_events where application_id = ?1 order by at', app.id)) } : null,
    eventsCreated: (await allRows(env, 'select id, title, starts_at, status from events where created_by = ?1 order by starts_at', me)).map((e) => ({ id: e.id, title: e.title, startsAt: e.starts_at, status: e.status })),
    projectsOwned: (await allRows(env, 'select id, title, kind, status from projects where owner_id = ?1 order by created_at', me)),
    guideLog: (await allRows(env, 'select at, feature, action, trigger_kind, summary from guide_log where target_profile_id = ?1 order by at', me))
      .map((l) => ({ at: l.at, feature: l.feature, action: l.action, trigger: l.trigger_kind, summary: l.summary })),
    guideChats: (await allRows(env, `select p.display_name as guide, d.created_at as at, case when d.sender_id = ?1 then 'you' else 'guide' end as sender, d.body
      from conversation_members mine join conversation_members other on other.conversation_id = mine.conversation_id and other.profile_id <> mine.profile_id
      join guides g on g.profile_id = other.profile_id join profiles p on p.id = g.profile_id
      join direct_messages d on d.conversation_id = mine.conversation_id and d.hidden_at is null
      where mine.profile_id = ?1 order by d.created_at`, me)).map((c) => ({ guide: c.guide, at: c.at, from: c.sender, body: c.body })),
    // Guide Memory (migration 0032): the notes guides keep about you from your chats with them.
    guideMemory: (await allRows(env, `select p.display_name as guide, m.note, m.created_at from guide_memories m join guides g on g.id = m.guide_id
      join profiles p on p.id = g.profile_id where m.profile_id = ?1 order by m.created_at`, me)).map((m) => ({ guide: m.guide, note: m.note, at: m.created_at })),
    // Engagement Tracker (Code check M2): check-ins with places, cards shared and received, the location setting.
    engagement: await exportEngagement(env, me),
  };
  return json(out);
}

/** request_account_deletion and private.erase_account. Sign-in ends everywhere, and the address can join again fresh. */
async function deleteAccount({ env, request, actor }) {
  const b = await readJson(request);
  const me = actor.id;
  const p = await env.DB.prepare('select handle, email, platform_role, deleted_at from profiles where id = ?1').bind(me).first();
  if (!p) return fail('Profile not found.', 404);
  if (p.deleted_at) return fail('This account is already deleted.');
  if (p.platform_role === 'super_admin') return fail('The super-admin account can\'t be deleted here.');
  if (btrim(b.confirmHandle ?? '').replace(/^@/, '').toLowerCase() !== String(p.handle).toLowerCase()) return fail('Type your handle to confirm.');
  // The same erase as the Super Admin's Delete and the trash purge (operations.js eraseStatements): every member-linked
  // table from the schema, credits on other people's projects kept as the name only (MEM-001 review).
  await env.DB.batch([
    ...(await eraseStatements(env, me)),
    auditStatement(env, me, 'member', 'A member deleted their account', { action: 'account_delete' }),
  ]);
  return json({ ok: true });
}

async function creditImportOn({ env }) {
  // On Cloudflare the TMDB key is the data service's own secret, set in the Cloudflare dashboard.
  return json(Boolean(env.TMDB_API_KEY));
}

export const memberRoutes = [
  { method: 'GET', path: '/account', module: 'accounts', allow: member, handler: account },
  { method: 'GET', path: '/viewer', module: 'accounts', allow: anyone, handler: viewer },
  { method: 'GET', path: '/profiles/:id', module: 'accounts', allow: anyone, handler: getProfile },
  { method: 'POST', path: '/profile/save', module: 'accounts', allow: member, handler: saveProfile },
  { method: 'POST', path: '/profile/handle', module: 'accounts', allow: member, handler: changeHandle },
  { method: 'GET', path: '/profile/handle-rules', module: 'handle_choice', allow: member, handler: handleRules },
  { method: 'POST', path: '/profile/skills', module: 'accounts', allow: member, handler: saveSkills },
  { method: 'POST', path: '/profile/card-order', module: 'accounts', allow: member, handler: saveCardOrder },
  { method: 'POST', path: '/profile/layout', module: 'accounts', allow: member, handler: saveLayout },
  { method: 'GET', path: '/profile-page/:handle', module: 'accounts', allow: anyone, handler: profilePage },
  { method: 'POST', path: '/members/find', module: 'accounts', allow: anyone, handler: findMembers },
  { method: 'POST', path: '/members/by-ids', module: 'accounts', allow: anyone, handler: membersByIds },
  { method: 'GET', path: '/onboarding/progress', module: 'accounts', allow: member, handler: getOnboarding },
  { method: 'POST', path: '/onboarding/step', module: 'accounts', allow: member, handler: saveOnboardingStep },
  { method: 'GET', path: '/settings', module: 'accounts', allow: member, handler: getSettings },
  { method: 'PUT', path: '/settings', module: 'accounts', allow: member, handler: saveSettings },
  { method: 'GET', path: '/account/export', module: 'accounts', allow: member, handler: exportData },
  { method: 'POST', path: '/account/delete', module: 'accounts', allow: member, handler: deleteAccount },
  { method: 'GET', path: '/credit-import-on', module: 'accounts', allow: anyone, handler: creditImportOn },
];
