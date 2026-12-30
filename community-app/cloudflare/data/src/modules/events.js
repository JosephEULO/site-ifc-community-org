// Events and RSVPs: piece 6 of moving the app to Cloudflare. The Events page's directory, hosting, editing, approval and
// Featured picks (20261117110000_events_directory.sql), RSVPs, the waitlist and sign-ups (20261113120000_community_features.sql),
// and an event's About text and banner switch (20261112101500_page_admin.sql). Each route stands in for the Supabase function or
// row rule named next to it, with the same refusal words, and does what the triggers on events and event_rsvps did:
// guard_event_approval, check_rich_text, set_lang, clear_translations, check_rsvp, after_rsvp_change, after_event_change
// (promote_waitlist and notify_event: the waitlist_spot and event_update notices), module_insert_guard, audit_content and
// note_audit_change (the first audit line of an update carries what changed).
import { hideHibernatedSql } from './hibernation.js';
import { anyone, member } from '../policies.js';
import { json, readJson, nowIso } from '../http.js';
import { auditStatement } from '../audit.js';
import { Problems, raiseProblems, btrim, chars, pictureProblem } from '../rules/profile.js';
import { cleanRichText, richTextProblems, detectLang } from '../rules/content.js';
import { viewerOf, canModerateSpace, looksAfterSpace, byIds } from '../posts.js';
import { moduleOn } from '../modules.js';
import { pushForNotificationStatements } from '../push.js';
import { chapterWriteRefusal } from './chapters.js';
import { ruleAllows, heldTiers, heldMeets, ladderMeets } from './collectivePlus.js';

const fail = (message, status = 400) => json({ error: 'refused', errors: String(message).split('\n').filter(Boolean) }, status);
const run = async (fn) => {
  try { return await fn(); } catch (e) { if (e instanceof Problems) return fail(e.message); throw e; }
};
const refuse = (message) => { throw new Problems([message]); };
const isId = (s) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);
const parse = (s) => { if (s == null) return null; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return null; } };
const TIERS = ['community', 'storyteller', 'talent', 'filmmaker', 'studio'];
const HALF_DAY = 12 * 3600e3;
const NOT_TAKING = "This event isn't taking RSVPs.";
const UNAVAILABLE = 'This event isn’t available.';
const NOT_ALLOWED = "You can't change this page.";

/** Timestamps as Postgres read them for timestamptz (a time with no zone is UTC there), stored as ISO text. */
function parseTs(s) {
  if (typeof s !== 'string' || !s.trim()) return null;
  let t = s.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) t += 'T00:00:00Z';
  else if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(t)) t = t.replace(' ', 'T') + 'Z';
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

// The rules behind the functions ---------------------------------------------------------------------------------------

/** private.effective_tier, without paid plans (none for a year): an active grant, else the profile's tier. */
async function effectiveTier(env, v) {
  if (!v.signedIn) return 'community';
  if (v.viewAs) return v.viewAs; // Super Admin "View as" a member level (Joey, Nov 28)
  const g = await env.DB.prepare('select tier, ends_at from tier_grants where profile_id = ?1').bind(v.id).first();
  if (g && (!g.ends_at || g.ends_at > nowIso())) return g.tier;
  return v.tier ?? 'community';
}

/** private.module_access_for(auth.uid(), 'events'): 'full', 'view' or 'locked', by the rule in module_access. */
async function eventsAccess(env, v, tier) {
  if (v.superAdmin) return 'full';
  const rule = parse((await env.DB.prepare("select rule from module_access where module_id = 'events'").first())?.rule);
  if (!rule) return 'full';
  const allowed = await ruleAllows(env, v.signedIn && !v.viewAs ? v.id : null, tier, rule);
  if (allowed) return 'full';
  return rule.below === 'view' ? 'view' : 'locked';
}

/** What the event rules need to know about the reader, read once per request. */
async function contextOf(env, actor) {
  const v = await viewerOf(env, actor);
  const tier = await effectiveTier(env, v);
  const held = await heldTiers(env, v.signedIn && !v.viewAs ? v.id : null, tier);
  const [eventsOn, challenges, access, mine, challengeEvents] = await Promise.all([
    moduleOn(env, 'events'),
    env.DB.prepare("select enabled from community_modules where id = 'challenges'").first(),
    eventsAccess(env, v, tier),
    v.signedIn ? env.DB.prepare('select space_id from space_members where profile_id = ?1').bind(v.id).all() : { results: [] },
    env.DB.prepare('select kickoff_event_id as a, screening_event_id as b from challenges').all(),
  ]);
  return {
    v, tier, held, eventsOn, access,
    challengesOn: (challenges?.enabled ?? 0) === 1, // private.challenges_on: off unless its row says on
    memberOf: new Set(mine.results.map((r) => r.space_id)),
    challengeEvents: new Set(challengeEvents.results.flatMap((r) => [r.a, r.b]).filter(Boolean)),
    spaces: new Map(), spaceEventsOff: new Set(),
  };
}

/** The Spaces of these events, and which of them have their Events switched off (private.space_module_on). */
async function loadSpaces(env, ctx, events) {
  const ids = [...new Set(events.map((e) => e.space_id).filter((id) => id && !ctx.spaces.has(id)))];
  if (!ids.length) return;
  const [spaces, off] = await Promise.all([
    byIds(env, 'select id, kind, visibility, min_tier, trashed_at from spaces where id in ({ids})', ids),
    byIds(env, "select space_id from space_modules where module_id = 'events' and enabled = 0 and space_id in ({ids})", ids),
  ]);
  for (const s of spaces) ctx.spaces.set(s.id, s);
  for (const r of off) ctx.spaceEventsOff.add(r.space_id);
}

const meetsTier = (ctx, needed) => !needed || ctx.v.superAdmin || (ctx.held ? heldMeets(ctx.held, needed) : ladderMeets(ctx.tier, needed));

/** private.can_participate_in_space (a trashed Space has no visibility, so nobody takes part). */
function canParticipate(ctx, space) {
  if (!space || space.trashed_at) return false;
  const inside = ctx.memberOf.has(space.id);
  if (space.visibility === 'public' || space.visibility === 'members') return ctx.v.signedIn && (inside || meetsTier(ctx, space.min_tier));
  // The Room's own moderators and Super Admins take part like members (Joey, Nov 29).
  if (space.visibility === 'private' || space.visibility === 'application') return inside || looksAfterSpace(ctx.v, space.id);
  return false;
}

/** private.event_locked: a Lab event, for someone outside the Lab. */
function eventLocked(ctx, spaceId) {
  const s = spaceId ? ctx.spaces.get(spaceId) : null;
  return Boolean(s && s.kind === 'lab' && !(canParticipate(ctx, s) || ctx.v.staff));
}

const isCreator = (v, e) => v.signedIn && e.created_by === v.id;

/**
 * The reading rules on events, all of them: "see events you may know about" (the events module's tier rule, can_see_space
 * and the Space's Events switch), "trashed events are hidden", "demo rows only while demo content is on", "submitted events
 * wait for approval", "challenge events follow the Challenges module" and "module switch".
 */
function canSee(ctx, e) {
  const { v } = ctx;
  if (!e || e.trashed_at) return false;
  const s = e.space_id ? ctx.spaces.get(e.space_id) : null;
  if (s && s.trashed_at) return false;
  if (e.is_demo === 1 && !v.demo) return false;
  if (!ctx.eventsOn && !v.staff) return false;
  if (!(e.approval === 'approved' || isCreator(v, e) || canModerateSpace(v, e.space_id))) return false;
  if (!(ctx.challengesOn || v.superAdmin || !ctx.challengeEvents.has(e.id))) return false;
  if (ctx.access === 'locked') return false;
  if (!e.space_id) return true;
  // private.can_see_space: private Spaces for their members and the Super Admin.
  const seesSpace = !s || s.visibility !== 'private' || ctx.memberOf.has(s.id) || v.superAdmin;
  return seesSpace && (!ctx.spaceEventsOff.has(e.space_id) || canModerateSpace(v, e.space_id) || isCreator(v, e));
}

/** "moderators, creators and Space moderators edit events", "trashed events can't be edited" and "module switch", on a row
 *  the reader can see (an update only reaches rows its reader can read). */
const canEdit = (ctx, e) => canSee(ctx, e) && (ctx.v.staff || isCreator(ctx.v, e) || (e.space_id != null && ctx.v.moderates.has(e.space_id)));

/** private.event_host_mode */
function hostMode(ctx, spaceId) {
  const { v } = ctx;
  if (!v.signedIn) return 'none';
  if (v.staff) return 'direct';
  if (spaceId && v.moderates.has(spaceId)) return 'direct';
  if (meetsTier(ctx, 'filmmaker')) return 'submit';
  return 'none';
}

/** private.event_kind_key */
function kindKey(k) {
  switch (String(k ?? '').trim().toLowerCase()) {
    case 'workshop': return 'workshop';
    case 'screening': return 'screening';
    case 'meetup': return 'meetup';
    case 'rough cuts': case 'rough_cuts': return 'rough_cuts';
    case 'panel': case 'panels & talks': return 'panel';
    case 'challenge': return 'challenge';
    default: return null;
  }
}

const text = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** private.check_event_input: the first problem, as the function raised it. Returns the cleaned values. */
async function checkEventInput(env, d) {
  const title = btrim(text(d.title));
  if (chars(title) < 3 || chars(title) > 100) refuse('Event titles need 3 to 100 characters.');
  const kind = kindKey(d.kind);
  if (!kind) refuse('Choose what kind of event it is.');
  const startsAt = parseTs(d.startsAt);
  if (!startsAt) refuse('Choose a date and start time.');
  let endsAt = null;
  if (text(d.endsAt) !== '') {
    endsAt = parseTs(d.endsAt);
    if (!endsAt || endsAt < startsAt) refuse('The end date has to be after the start.');
  }
  const location = btrim(text(d.location));
  if (chars(location) < 2 || chars(location) > 100) refuse('Add where it happens (or “Online”).');
  const summary = btrim(text(d.summary));
  if (chars(summary) < 10 || chars(summary) > 200) refuse('Summaries need 10 to 200 characters.');
  const description = text(d.description);
  if (chars(description) > 6000) refuse('Keep the description shorter.');
  const status = d.status == null ? 'scheduled' : text(d.status);
  if (!['scheduled', 'postponed', 'cancelled'].includes(status)) refuse('Choose a status from the list.');
  const spaceId = text(d.spaceId) === '' ? null : text(d.spaceId);
  if (spaceId && !(isId(spaceId) && (await env.DB.prepare('select 1 from spaces where id = ?1').bind(spaceId).first()))) refuse('Choose a Space from the list.');
  const online = d.online === true || d.online === 'true';
  return { title, kind, startsAt, endsAt, location, summary, description, status, spaceId, online };
}

/** private.check_event_space */
function checkEventSpace(ctx, spaceId, mode) {
  if (spaceId && mode === 'submit' && !canParticipate(ctx, ctx.spaces.get(spaceId))) refuse('Choose a Space you belong to.');
}

/** private.module_insert_guard('events') */
const guardModule = (ctx) => { if (!ctx.eventsOn && !ctx.v.staff) refuse('Events are switched off right now.'); };

/** private.notify_event (with private.wants_notice): never to the actor, never to a deleted account, only when wanted. */
function noticeInsert(env, recipient, kind, actorId, eventId, detail = null) {
  return env.DB.prepare(`insert into notifications (profile_id, kind, actor_id, event_id, detail, created_at)
    select ?1, ?2, ?3, ?4, ?5, ?6 where ?1 is not null and ?1 is not ?3
      and exists (select 1 from profiles p where p.id = ?1 and p.deleted_at is null)
      and coalesce((select s.notify_events from account_settings s where s.profile_id = ?1), 1) = 1`)
    .bind(recipient, kind, actorId ?? null, eventId, detail, nowIso());
}
/** The notice and its push (push.js), right after it in the batch. */
const noticeStatement = (env, ...args) => [noticeInsert(env, ...args), ...pushForNotificationStatements(env)];

/** clock_timestamp(): each place in line gets its own moment, in order. */
function clock() {
  let last = 0;
  return () => { last = Math.max(Date.now(), last + 1); return new Date(last).toISOString(); };
}

const byLine = (a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.profile_id < b.profile_id ? -1 : a.profile_id > b.profile_id ? 1 : 0);

/**
 * private.promote_waitlist on the RSVPs as they stand after the change (`rsvps` is updated in place). Each move up is an
 * update that check_rsvp checks again (below the first trigger level, so not the Lab lock or closed sign-ups), and the
 * person moved up is told (waitlist_spot).
 */
function promotion(env, e, rsvps, stamp) {
  const out = [];
  if (e.capacity == null) return out;
  let going = rsvps.filter((r) => r.status === 'going').length;
  const line = rsvps.filter((r) => r.status === 'waitlist').sort(byLine);
  while (going < e.capacity && line.length) {
    const r = line.shift();
    if (e.trashed_at || e.status === 'cancelled' || e.approval !== 'approved') refuse(NOT_TAKING);
    if (Date.parse(e.starts_at) < Date.now() - HALF_DAY) refuse('This event has already happened.');
    r.status = 'going';
    r.created_at = stamp();
    out.push(env.DB.prepare("update event_rsvps set status = 'going', created_at = ?3, updated_at = ?3 where event_id = ?1 and profile_id = ?2").bind(e.id, r.profile_id, r.created_at));
    out.push(...noticeStatement(env, r.profile_id, 'waitlist_spot', null, e.id));
    going += 1;
  }
  return out;
}

const loadRsvps = async (env, eventId) => (await env.DB.prepare('select profile_id, status, created_at from event_rsvps where event_id = ?1').bind(eventId).all()).results;

// Updating an event, with its triggers -----------------------------------------------------------------------------------

const BOOL_COLS = ['show_avatar', 'registration_required', 'is_demo', 'online'];
const JSON_COLS = ['banner', 'image'];
const EDITABLE = ['title', 'kind', 'starts_at', 'ends_at', 'location', 'online', 'space_id', 'summary', 'description', 'status', 'approval', 'approval_note',
  'banner', 'image', 'show_avatar', 'capacity', 'registration_required', 'registration_closes_at', 'lang', 'updated_at'];
const asJson = (k, val) => (BOOL_COLS.includes(k) ? val === 1 || val === true : JSON_COLS.includes(k) ? parse(val) : val);
const LABEL = { starts_at: 'date and time', space_id: 'Space', looking_for: 'looking for', banner: 'banner', image: 'picture', still: 'picture', location: 'place' };
const TRACKED = ['title', 'summary', 'description', 'location', 'starts_at', 'ends_at', 'kind', 'space_id'];
const differs = (a, b) => (a ?? null) !== (b ?? null);

/** private.audit_content for an edited event, with note_audit_change's before and after on the first line it writes. */
function auditStatements(env, actorId, old, next) {
  const keys = Object.keys(next).filter((k) => k !== 'updated_at' && differs(old[k], next[k]));
  if (!keys.length) return [];
  const before = {}; const after = {};
  for (const k of keys) { before[k] = asJson(k, old[k]); after[k] = asJson(k, next[k]); }
  let target = { kind: 'event', target: old.id, before, after };
  const out = [];
  const audit = (summary, detail = null) => { out.push(auditStatement(env, actorId, 'event', summary, { detail, ...(target ?? {}) })); target = null; };
  if (keys.includes('description')) audit(`Edited About for ${next.title}`);
  if (keys.includes('show_avatar')) audit(`${next.show_avatar === 1 ? 'Turned on' : 'Turned off'} the picture on the banner of ${next.title}`);
  const changes = keys.filter((k) => k !== 'description' && k !== 'show_avatar').map((k) => LABEL[k] ?? k).sort((a, b) => a.localeCompare(b, 'en'));
  if (changes.length) audit(`Edited the event ${old.title}`, `Changed the ${changes.join(', ')}${next.status !== old.status ? `. Now: ${next.status}` : ''}`);
  return out;
}

/**
 * One update of an event row and what its triggers did. `set` holds the columns the statement sets (D1 values). `direct`
 * is an update by the member themselves (setEventPicture, setEventRegistration, About and the banner switch), where the
 * app-user triggers apply: check_rich_text's limits and guard_event_approval. save_event and review_event ran as the
 * database owner, where those step aside.
 */
async function updateStatements(env, ctx, old, set, { direct }) {
  const { v } = ctx;
  const next = { ...old, ...set };
  if ('description' in set) {
    next.description = cleanRichText(set.description);
    if (direct && next.description !== old.description) raiseProblems(richTextProblems(next.description, 2000, 'Event details'));
  }
  if (direct && !v.staff) {
    if (differs(next.approval, old.approval) || differs(next.approval_note, old.approval_note)) refuse('Only the team can approve events.');
    const keepsSpaceRights = old.space_id != null && v.moderates.has(old.space_id) && (next.space_id == null || v.moderates.has(next.space_id));
    if (old.approval === 'approved' && !keepsSpaceRights && TRACKED.some((k) => differs(next[k], old[k]))) next.approval = 'pending';
  }
  const textSet = 'summary' in set || 'description' in set;
  if (textSet) next.lang = detectLang([next.summary, next.description].filter((x) => x != null).join('\n'));
  next.updated_at = nowIso();
  const out = [env.DB.prepare(`update events set ${EDITABLE.map((k, i) => `${k} = ?${i + 2}`).join(', ')} where id = ?1`).bind(old.id, ...EDITABLE.map((k) => next[k] ?? null))];
  // after_event_change (update of capacity, status, starts_at, location)
  if (['capacity', 'status', 'starts_at', 'location'].some((k) => k in set)) {
    const stamp = clock();
    let rsvps = null;
    if (differs(next.capacity, old.capacity)) { rsvps = await loadRsvps(env, old.id); out.push(...promotion(env, next, rsvps, stamp)); }
    const what = differs(next.status, old.status) ? `status:${next.status}` : differs(next.starts_at, old.starts_at) ? 'moved' : differs(next.location, old.location) ? 'place' : null;
    if (what && !next.trashed_at) {
      rsvps ??= await loadRsvps(env, old.id);
      for (const r of rsvps.filter((x) => x.status === 'going' || x.status === 'waitlist')) out.push(...noticeStatement(env, r.profile_id, 'event_update', v.id, old.id, what.slice(0, 40)));
    }
  }
  out.push(...auditStatements(env, v.id, old, next));
  if (textSet && (differs(next.lang, old.lang) || differs(next.summary, old.summary) || differs(next.description, old.description))) {
    out.push(env.DB.prepare("delete from content_translations where kind = 'event' and item_id = ?1").bind(old.id));
  }
  return { statements: out, next };
}

const liveEvent = (env, id) => (isId(id) ? env.DB.prepare('select * from events where id = ?1 and trashed_at is null').bind(id).first() : null);

/** An event the reader may see, with its Space loaded, or null. */
async function seeEvent(env, ctx, id) {
  const e = isId(id) ? await env.DB.prepare('select * from events where id = ?1').bind(id).first() : null;
  if (!e) return null;
  await loadSpaces(env, ctx, [e]);
  return canSee(ctx, e) ? e : null;
}

// The directory ------------------------------------------------------------------------------------------------------------

/** public.event_directory(since): every event the reader may see that ended in the last 30 days or later, oldest first. */
async function directory({ env, actor, url }) {
  const ctx = await contextOf(env, actor);
  const { v } = ctx;
  const since = parseTs(url.searchParams.get('since') ?? '') ?? new Date(Date.now() - 30 * 86400e3).toISOString();
  const all = (await env.DB.prepare('select * from events where trashed_at is null and coalesce(ends_at, starts_at) >= ?1 order by starts_at, id').bind(since).all()).results;
  await loadSpaces(env, ctx, all);
  const events = all.filter((e) => canSee(ctx, e));
  const ids = events.map((e) => e.id);
  const [features, counts, mine] = await Promise.all([
    byIds(env, 'select event_id, rank from event_features where event_id in ({ids})', ids),
    byIds(env, "select event_id, status, count(*) as n from event_rsvps where status in ('going', 'interested') and event_id in ({ids}) group by event_id, status", ids),
    v.signedIn ? byIds(env, 'select event_id, status from event_rsvps where profile_id = ?1 and event_id in ({ids})', ids, [v.id]) : [],
  ]);
  const rank = new Map(features.map((f) => [f.event_id, f.rank]));
  const count = (id, status) => counts.find((c) => c.event_id === id && c.status === status)?.n ?? 0;
  const my = new Map(mine.map((r) => [r.event_id, r.status]));
  return json(events.map((e) => {
    const locked = eventLocked(ctx, e.space_id);
    return {
      id: e.id, title: e.title, kind: e.kind, startsAt: e.starts_at, endsAt: e.ends_at, location: e.location, online: e.online === 1, spaceId: e.space_id,
      lab: ctx.spaces.get(e.space_id)?.kind === 'lab', locked, summary: e.summary, description: locked ? '' : e.description,
      banner: parse(e.banner), image: parse(e.image), status: e.status, createdBy: e.created_by, showAvatar: e.show_avatar === 1, isDemo: e.is_demo === 1,
      approval: e.approval, approvalNote: isCreator(v, e) || v.staff ? e.approval_note : '', featuredRank: rank.get(e.id) ?? null,
      capacity: e.capacity, registrationRequired: e.registration_required === 1,
      going: count(e.id, 'going'), interested: count(e.id, 'interested'), myRsvp: my.get(e.id) ?? null,
    };
  }));
}

/** public.my_event_host_mode */
async function myHostMode({ env, actor }) {
  const ctx = await contextOf(env, actor);
  if (hostMode(ctx, null) === 'direct') return json('direct');
  if (ctx.v.moderates.size) return json('space');
  return json(hostMode(ctx, null));
}

// Hosting, editing, approval and Featured picks --------------------------------------------------------------------------

/** public.create_event: { id, approval }. Hosts publish straight away; Collective+ Creator members submit for the team's approval. */
async function createEvent({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request, 32 * 1024);
    const ctx = await contextOf(env, actor);
    const { v } = ctx;
    if (!v.signedIn) refuse('Sign in to host an event.');
    const rawSpace = text(d.spaceId) === '' ? null : text(d.spaceId);
    if (rawSpace && isId(rawSpace)) await loadSpaces(env, ctx, [{ space_id: rawSpace }]);
    const mode = hostMode(ctx, rawSpace);
    if (mode === 'none') refuse('Hosting events comes with Collective+ Creator and up.');
    const i = await checkEventInput(env, d);
    checkEventSpace(ctx, i.spaceId, mode);
    // The chapter area rule (Chapters, migration 0029): only while its switch is on and the Space is a chapter's.
    { const no = await chapterWriteRefusal(env, v, i.spaceId); if (no) refuse(no); }
    const approval = mode === 'direct' ? 'approved' : 'pending';
    // The insert's triggers: check_rich_text cleans the details, the events module switch, set_lang.
    guardModule(ctx);
    const description = cleanRichText(i.description);
    const id = crypto.randomUUID();
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare(`insert into events (id, title, kind, starts_at, ends_at, location, online, space_id, summary, description, status, approval, created_by, lang, created_at, updated_at)
        values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?15)`)
        .bind(id, i.title, i.kind, i.startsAt, i.endsAt, i.location, i.online ? 1 : 0, i.spaceId, i.summary, description, i.status, approval, v.id,
          detectLang(`${i.summary}\n${description}`), now),
      // audit_content's line for a new event ("The events audit trigger logs the new event.").
      auditStatement(env, v.id, 'event', `Created the event ${i.title}`),
    ]);
    return json({ id, approval });
  });
}

/** public.save_event: { id, approval }. Anyone who can't publish sends an approved or declined event back for review. */
async function saveEvent({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request, 32 * 1024);
    const ctx = await contextOf(env, actor);
    const { v } = ctx;
    const e = await liveEvent(env, params.id);
    if (!e) refuse("That event isn't here.");
    // private.can_manage_event, or its creator.
    const manages = v.staff || isCreator(v, e) || (e.space_id != null && v.moderates.has(e.space_id));
    if (!manages) refuse("Only the event's host or the team can edit it.");
    const i = await checkEventInput(env, d);
    if (i.spaceId) await loadSpaces(env, ctx, [{ space_id: i.spaceId }]);
    if (i.spaceId !== e.space_id && i.spaceId != null && hostMode(ctx, i.spaceId) === 'none') refuse('Choose a Space you can post events in.');
    if (i.spaceId !== e.space_id) checkEventSpace(ctx, i.spaceId, hostMode(ctx, i.spaceId));
    // Moving an event into a chapter's Space follows the chapter's area rule, as creating one there does.
    if (i.spaceId !== e.space_id) { const no = await chapterWriteRefusal(env, v, i.spaceId); if (no) refuse(no); }
    const publisher = v.staff || (e.space_id != null && canModerateSpace(v, e.space_id) && (i.spaceId == null || canModerateSpace(v, i.spaceId)));
    const approval = publisher ? e.approval : e.approval === 'approved' || e.approval === 'declined' ? 'pending' : e.approval;
    const { statements } = await updateStatements(env, ctx, e, {
      title: i.title, kind: i.kind, starts_at: i.startsAt, ends_at: i.endsAt, location: i.location, online: i.online ? 1 : 0, space_id: i.spaceId,
      summary: i.summary, description: i.description, status: i.status, approval,
    }, { direct: false });
    await env.DB.batch(statements);
    return json({ id: e.id, approval });
  });
}

/** public.review_event: approve or decline, with a note. A declined event leaves the Featured picks. */
async function reviewEvent({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const ctx = await contextOf(env, actor);
    const { v } = ctx;
    if (!v.staff) refuse('Only the team can approve events.');
    const e = await liveEvent(env, params.id);
    if (!e) refuse("That event isn't here.");
    const note = d.note == null ? '' : text(d.note);
    if (chars(note) > 300) refuse('Keep the note to 300 characters.');
    const approve = Boolean(d.approve);
    const next = { approval: approve ? 'approved' : 'declined', approval_note: btrim(note) };
    const before = {}; const after = {};
    for (const k of Object.keys(next)) if (differs(e[k], next[k])) { before[k] = e[k]; after[k] = next[k]; }
    const out = [env.DB.prepare('update events set approval = ?2, approval_note = ?3, updated_at = ?4 where id = ?1').bind(e.id, next.approval, next.approval_note, nowIso())];
    if (!approve) out.push(env.DB.prepare('delete from event_features where event_id = ?1').bind(e.id));
    out.push(auditStatement(env, v.id, 'event', `${approve ? 'Approved' : 'Declined'} the event ${e.title}`, {
      detail: btrim(note) === '' ? null : btrim(note), ...(Object.keys(before).length ? { kind: 'event', target: e.id, before, after } : {}),
    }));
    await env.DB.batch(out);
    return json(true);
  });
}

/** public.save_featured_events: up to 5 published events, in order (the first spelling of each kept). */
async function saveFeatured({ env, actor, request }) {
  return run(async () => {
    const d = await readJson(request);
    const ctx = await contextOf(env, actor);
    const { v } = ctx;
    const picked = [...new Set((Array.isArray(d.events) ? d.events : []).map(String))];
    if (!v.staff) refuse('Only the team can pick featured events.');
    if (picked.length > 5) refuse('Feature up to 5 events.');
    const ok = await byIds(env, "select id from events where trashed_at is null and approval = 'approved' and id in ({ids})", picked.filter(isId));
    if (ok.length !== picked.length) refuse('Only published events can be featured.');
    const now = nowIso();
    await env.DB.batch([
      env.DB.prepare('delete from event_features'),
      ...picked.map((id, k) => env.DB.prepare('insert into event_features (event_id, rank, picked_by, picked_at) values (?1, ?2, ?3, ?4)').bind(id, k + 1, v.id, now)),
      auditStatement(env, v.id, 'event', 'Changed featured events', { detail: `${picked.length} featured` }),
    ]);
    return json(picked);
  });
}

// Pictures, About and the banner switch: straight updates of the row by the member ------------------------------------------

/** setEventPicture: the event's banner or picture, for whoever may edit the event (the "edit events" rules). */
async function setPicture({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const ctx = await contextOf(env, actor);
    const e = await seeEvent(env, ctx, params.id);
    if (!e || !canEdit(ctx, e)) refuse('Only the event’s host and the team can change its pictures.');
    const picture = d.picture ?? null;
    raiseProblems([pictureProblem(picture)].filter(Boolean));
    const column = d.slot === 'banner' ? 'banner' : 'image';
    const { statements } = await updateStatements(env, ctx, e, { [column]: picture === null ? null : JSON.stringify(picture) }, { direct: true });
    await env.DB.batch(statements);
    return json({ id: e.id });
  });
}

/** setPageAbout for an event: the "edit events" rules, check_rich_text ('Event details', 2000), guard_event_approval and audit_content. */
async function setAbout({ env, actor, request, params }) {
  return run(async () => {
    const { text: words } = await readJson(request, 32 * 1024);
    const ctx = await contextOf(env, actor);
    const e = await seeEvent(env, ctx, params.id);
    if (!e || !canEdit(ctx, e)) refuse(NOT_ALLOWED);
    const description = cleanRichText(words);
    if (description !== e.description) {
      const { statements } = await updateStatements(env, ctx, e, { description }, { direct: true });
      await env.DB.batch(statements);
    }
    return json({ description });
  });
}

/** setPageShowAvatar for an event: the event picture over its banner, on or off. */
async function setShowAvatar({ env, actor, request, params }) {
  return run(async () => {
    const { on } = await readJson(request);
    const ctx = await contextOf(env, actor);
    const e = await seeEvent(env, ctx, params.id);
    if (!e || !canEdit(ctx, e)) refuse(NOT_ALLOWED);
    const next = on ? 1 : 0;
    if (next !== e.show_avatar) {
      const { statements } = await updateStatements(env, ctx, e, { show_avatar: next }, { direct: true });
      await env.DB.batch(statements);
    }
    return json({ show_avatar: Boolean(on) });
  });
}

// Attendance, RSVPs and sign-ups --------------------------------------------------------------------------------------------

const REG_DEFAULT = { capacity: null, registrationRequired: false, registrationClosesAt: null };

/** public.event_attendance, and the first six people going (the event_rsvps reading rule, for signed-in members). */
async function attendance({ env, actor, params }) {
  const ctx = await contextOf(env, actor);
  const { v } = ctx;
  const e = await seeEvent(env, ctx, params.id);
  if (!e) return json(null);
  // Hibernated members (switch account_hibernation) are left out of the faces shown; the counts still include them.
  const awake = await hideHibernatedSql(env, actor, 'p');
  const [counts, mine, first] = await Promise.all([
    env.DB.prepare('select status, count(*) as n from event_rsvps where event_id = ?1 group by status').bind(e.id).all(),
    v.signedIn ? env.DB.prepare('select status from event_rsvps where event_id = ?1 and profile_id = ?2').bind(e.id, v.id).first() : null,
    v.signedIn ? env.DB.prepare(`select p.id, p.handle, p.display_name, p.avatar, p.is_demo, p.trashed_at from event_rsvps r join profiles p on p.id = r.profile_id
      where r.event_id = ?1 and r.status = 'going'${awake} order by r.created_at limit 6`).bind(e.id).all() : { results: [] },
  ]);
  const n = (s) => counts.results.find((c) => c.status === s)?.n ?? 0;
  return json({
    going: n('going'), interested: n('interested'), waitlist: n('waitlist'),
    capacity: e.capacity, registrationRequired: e.registration_required === 1, registrationClosesAt: e.registration_closes_at, mine: mine?.status ?? null,
    // Hidden people (trashed, or demo while it's off) come back without a profile, and the app leaves them out.
    goingPeople: first.results.filter((p) => (!p.trashed_at || p.id === v.id) && (p.is_demo !== 1 || v.demo))
      .map((p) => ({ id: p.id, handle: p.handle, display_name: p.display_name, avatar: parse(p.avatar) })),
  });
}

/**
 * setRsvp: going, interested or (null) no RSVP. The app upserts, so check_rsvp runs as for a new row (closed sign-ups stop
 * anyone asking to go), then as an update; a full event puts a new "going" on the waitlist; giving up a place moves the
 * waitlist up (after_rsvp_change).
 */
async function setRsvp({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const ctx = await contextOf(env, actor);
    const { v } = ctx;
    if (!v.signedIn) refuse('Sign in to RSVP.');
    if (!isId(params.id)) refuse(UNAVAILABLE);
    const stamp = clock();
    const rsvps = await loadRsvps(env, params.id);
    const old = rsvps.find((r) => r.profile_id === v.id) ?? null;
    if (d.status == null) {
      // "cancel your own RSVP", which the module switch closes to everyone but moderators (nothing is deleted then).
      if (!old || (!ctx.eventsOn && !v.staff)) return json(null);
      const out = [env.DB.prepare('delete from event_rsvps where event_id = ?1 and profile_id = ?2').bind(params.id, v.id)];
      if (old.status === 'going') {
        const e = await env.DB.prepare('select * from events where id = ?1').bind(params.id).first();
        if (e) out.push(...promotion(env, e, rsvps.filter((r) => r !== old), stamp));
      }
      await env.DB.batch(out);
      return json(null);
    }
    const wanted = d.status === 'waitlist' ? 'going' : d.status;
    if (wanted !== 'going' && wanted !== 'interested') refuse('Choose going or interested.');
    const e = await env.DB.prepare('select * from events where id = ?1').bind(params.id).first();
    if (!e) refuse(UNAVAILABLE);
    await loadSpaces(env, ctx, [e]);
    // private.check_rsvp
    if (e.trashed_at || e.status === 'cancelled' || e.approval !== 'approved') refuse(NOT_TAKING);
    if (eventLocked(ctx, e.space_id)) refuse('This event is for Lab members.');
    if (Date.parse(e.starts_at) < Date.now() - HALF_DAY) refuse('This event has already happened.');
    if (e.registration_required === 1 && wanted === 'interested') refuse('This workshop needs a sign-up, not an "interested".');
    if (e.registration_closes_at && Date.parse(e.registration_closes_at) < Date.now() && wanted === 'going') refuse('Sign-ups for this workshop have closed.');
    guardModule(ctx);
    // "RSVP for yourself to events you can see"
    if (!canSee(ctx, e)) refuse(UNAVAILABLE);
    // The chapter area rule (Chapters, migration 0029): only while its switch is on and the Space is a chapter's.
    { const no = await chapterWriteRefusal(env, v, e.space_id); if (no) refuse(no); }
    let status = wanted;
    if (wanted === 'going' && old?.status !== 'going' && e.capacity != null && rsvps.filter((r) => r.status === 'going').length >= e.capacity) status = 'waitlist';
    const createdAt = old && old.status === status ? old.created_at : stamp();
    const out = [env.DB.prepare(`insert into event_rsvps (event_id, profile_id, status, created_at, updated_at) values (?1, ?2, ?3, ?4, ?5)
      on conflict (event_id, profile_id) do update set status = excluded.status, created_at = excluded.created_at, updated_at = excluded.updated_at`)
      .bind(e.id, v.id, status, createdAt, nowIso())];
    if (old?.status === 'going' && status !== 'going') {
      const after = rsvps.map((r) => (r === old ? { ...r, status } : r));
      out.push(...promotion(env, e, after, stamp));
    }
    await env.DB.batch(out);
    return json(status);
  });
}

/** getRegistration: capacity and sign-ups of an event the reader may see, else none. */
async function registration({ env, actor, params }) {
  const ctx = await contextOf(env, actor);
  const e = await seeEvent(env, ctx, params.id);
  if (!e) return json(REG_DEFAULT);
  return json({ capacity: e.capacity, registrationRequired: e.registration_required === 1, registrationClosesAt: e.registration_closes_at });
}

/** setEventRegistration: a straight update of capacity and sign-ups by the event's organisers; a bigger capacity moves people up. */
async function setRegistration({ env, actor, request, params }) {
  return run(async () => {
    const d = await readJson(request);
    const ctx = await contextOf(env, actor);
    const e = await seeEvent(env, ctx, params.id);
    if (!e || !canEdit(ctx, e)) refuse('Only the event’s organisers can change this.');
    const capacity = d.capacity ?? null;
    // events_capacity_check
    if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 10000)) refuse('Capacity is a number from 1 to 10,000, or blank for no limit.');
    let closes = null;
    if (d.registrationClosesAt != null && d.registrationClosesAt !== '') {
      closes = parseTs(d.registrationClosesAt);
      if (!closes) refuse('Choose when sign-ups close.');
    }
    const { statements, next } = await updateStatements(env, ctx, e, { capacity, registration_required: d.registrationRequired ? 1 : 0, registration_closes_at: closes }, { direct: true });
    await env.DB.batch(statements);
    return json({ capacity: next.capacity, registrationRequired: next.registration_required === 1, registrationClosesAt: next.registration_closes_at });
  });
}

// Routes -----------------------------------------------------------------------------------------------------------------

export const eventRoutes = [
  { method: 'GET', path: '/events/directory', module: 'events', allow: anyone, handler: directory },
  { method: 'GET', path: '/events/host-mode', module: 'events', allow: anyone, handler: myHostMode },
  { method: 'POST', path: '/events', module: 'events', allow: anyone, handler: createEvent },
  { method: 'POST', path: '/events/featured', module: 'events', allow: anyone, handler: saveFeatured },
  { method: 'POST', path: '/events/:id/save', module: 'events', allow: anyone, handler: saveEvent },
  { method: 'POST', path: '/events/:id/review', module: 'events', allow: anyone, handler: reviewEvent },
  { method: 'POST', path: '/events/:id/picture', module: 'events', allow: member, handler: setPicture },
  { method: 'POST', path: '/events/:id/about', module: 'events', allow: member, handler: setAbout },
  { method: 'POST', path: '/events/:id/show-avatar', module: 'events', allow: member, handler: setShowAvatar },
  { method: 'GET', path: '/events/:id/attendance', module: 'events', allow: anyone, handler: attendance },
  { method: 'POST', path: '/events/:id/rsvp', module: 'events', allow: anyone, handler: setRsvp },
  { method: 'GET', path: '/events/:id/registration', module: 'events', allow: anyone, handler: registration },
  { method: 'POST', path: '/events/:id/registration', module: 'events', allow: member, handler: setRegistration },
];
