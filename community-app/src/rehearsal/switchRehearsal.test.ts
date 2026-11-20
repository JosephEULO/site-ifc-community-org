/**
 * Switch rehearsal (App-Switch-Map.md): the app's Cloudflare twins against the REAL data service, end to end. No stubbed
 * fetch: the data service runs locally in Miniflare with every D1 migration applied and a small seeded community (see
 * the data worker's rehearsal/serve.mjs), and each journey goes through the app's own public module doors
 * ('@/core/api', '@/core/collab', '@/core/community', ...) exactly as the screens call them.
 *
 * Run it with ./run-rehearsal.sh (in the data worker copy), or by hand:
 *   node rehearsal/serve.mjs --port 8799 --seed-out /tmp/seed.json      (in the data worker)
 *   REHEARSAL_SEED=/tmp/seed.json VITE_BACKEND=cloudflare VITE_DATA_URL=http://127.0.0.1:8799 \
 *     npx vitest run src/rehearsal/switchRehearsal.test.ts                 (in community-app)
 * Without REHEARSAL_SEED the whole file is skipped, so the normal test run is unaffected.
 *
 * Each journey checks that the answer has the shape the screens use (non-null, the right fields, no NaN or
 * "Invalid Date" from a mapping that didn't find its column), that refusals come back as the app's normal refusal
 * shape ({ ok: false, errors: [...] }, null or an empty list, as the Supabase twin answered) and never as a throw, and
 * that no function a journey uses rejects with NotOnCloudflareYet.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '@/core/types';

interface Person { id: string; handle: string; email: string; token: string; name: string }
interface Seed {
  url: string; lounge: string; spaceId: string; postId: string; otherPostId: string; commentId: string; eventId: string;
  projectId: string; challengeId: string; conversationId: string; people: Record<'admin' | 'mod' | 'ana' | 'ben', Person>; moduleRows?: boolean;
}

const SEED_PATH = process.env.REHEARSAL_SEED;
const seed: Seed | null = SEED_PATH ? JSON.parse(readFileSync(SEED_PATH, 'utf8')) : null;

// ---- the doors, loaded fresh with VITE_BACKEND=cloudflare -----------------------------------------------------------
type Doors = {
  api: typeof import('@/core/api');
  client: typeof import('@/core/api/cloudflareClient');
  collab: typeof import('@/core/collab');
  community: typeof import('@/core/community');
  eventsDir: typeof import('@/core/eventsDir');
  projectsDir: typeof import('@/core/projectsDir');
  challenges: typeof import('@/core/challenges');
  live: typeof import('@/core/live');
  billing: typeof import('@/core/billing');
  operations: typeof import('@/core/operations');
  onboarding: typeof import('@/core/onboardingSignups');
  directory: typeof import('@/core/directory');
  spacesDir: typeof import('@/core/spacesDir');
};
let d: Doors;
let adminStore: typeof import('@/core/api/adminStore')['adminStore'];
let loadModuleSwitches: typeof import('@/core/api/cloudflareAdmin')['loadModuleSwitches'];
/** What ModuleSync does after each sign-in on Cloudflare: the switches from GET /modules into the app's adminStore. */
async function syncModules() {
  const switches = await loadModuleSwitches();
  if (switches) adminStore.replaceModules(switches as never); else adminStore.useLastKnownModules();
}

/** Every function a journey called, and the ones that refused with NotOnCloudflareYet (or threw at all). */
const used = new Set<string>();
const notMoved = new Set<string>();
const threw: string[] = [];
/** What each call answered, written to REHEARSAL_DUMP (when set) for reading the shapes by eye. */
const results: Record<string, unknown[]> = {};
const isNotMoved = (e: unknown) => (e as Error)?.constructor?.name === 'NotOnCloudflareYet' || /hasn’t moved to the new data service yet/.test(String((e as Error)?.message));

function track<T extends object>(label: string, mod: T): T {
  return new Proxy(mod, {
    get(target, key) {
      const v = (target as Record<string | symbol, unknown>)[key];
      if (typeof v !== 'function' || typeof key !== 'string' || /^[A-Z]/.test(key)) return v;
      return (...args: unknown[]) => {
        const name = `${label}.${key}`;
        used.add(name);
        const note = (e: unknown) => { if (isNotMoved(e)) notMoved.add(name); threw.push(`${name}: ${String((e as Error)?.message ?? e)}`); throw e; };
        const keep = (r: unknown) => { (results[name] ??= []).push(r); return r; };
        try {
          const r = (v as (...a: unknown[]) => unknown).apply(target, args);
          return r && typeof (r as Promise<unknown>).then === 'function' ? (r as Promise<unknown>).then(keep, note) : keep(r);
        } catch (e) { return note(e); }
      };
    },
  });
}

const env = () => { vi.stubEnv('VITE_BACKEND', 'cloudflare'); vi.stubEnv('VITE_DATA_URL', seed!.url); };

/** A screen's sign-in state: the session token in this browser, then the viewer the app builds from /viewer. */
async function as(who: keyof Seed['people'] | 'visitor'): Promise<Viewer> {
  d.client.setSessionToken(who === 'visitor' ? null : seed!.people[who].token);
  return d.api.getSessionViewer();
}

/** Values a mapping makes when it reads a column the data service didn't send. */
function badValues(value: unknown, path = '$', out: string[] = [], depth = 0): string[] {
  if (depth > 6) return out;
  if (typeof value === 'number' && Number.isNaN(value)) out.push(`${path} is NaN`);
  else if (typeof value === 'string' && /^(Invalid Date|NaN|undefined|\[object Object\])$/.test(value)) out.push(`${path} is "${value}"`);
  else if (Array.isArray(value)) value.slice(0, 20).forEach((v, i) => badValues(v, `${path}[${i}]`, out, depth + 1));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) badValues(v, `${path}.${k}`, out, depth + 1);
  return out;
}
const clean = (label: string, value: unknown) => expect.soft(badValues(value), `${label}: values a mapping got wrong`).toEqual([]);
/** The app's normal refusal: { ok: false, errors: [words] }. */
const refused = (label: string, r: unknown) => {
  expect.soft(r, `${label}: refusal shape`).toMatchObject({ ok: false, errors: [expect.any(String)] });
  expect.soft((r as { errors?: string[] }).errors?.[0], `${label}: refusal words`).not.toMatch(/Something went wrong|server_error/);
};
const okValue = <T>(label: string, r: { ok: boolean; value?: T; errors?: string[] }): T => {
  expect.soft(r, `${label}: ${JSON.stringify((r as { errors?: string[] }).errors ?? '')}`).toMatchObject({ ok: true });
  return r.value as T;
};
const isoish = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/);

describe.skipIf(!seed)('switch rehearsal: Cloudflare twins against the real data service', () => {
  beforeAll(async () => {
    env();
    vi.resetModules();
    const raw = {
      api: await import('@/core/api'), client: await import('@/core/api/cloudflareClient'), collab: await import('@/core/collab'),
      community: await import('@/core/community'), eventsDir: await import('@/core/eventsDir'), projectsDir: await import('@/core/projectsDir'),
      challenges: await import('@/core/challenges'), live: await import('@/core/live'), billing: await import('@/core/billing'),
      operations: await import('@/core/operations'), onboarding: await import('@/core/onboardingSignups'), directory: await import('@/core/directory'),
      spacesDir: await import('@/core/spacesDir'),
    };
    expect(raw.api.BACKEND).toBe('cloudflare');
    adminStore = (await import('@/core/api/adminStore')).adminStore;
    loadModuleSwitches = (await import('@/core/api/cloudflareAdmin')).loadModuleSwitches;
    d = Object.fromEntries(Object.entries(raw).map(([k, m]) => [k, k === 'client' ? m : track(k, m as object)])) as Doors;
  }, 60_000);
  beforeEach(async () => { env(); await syncModules(); });

  it('sign-in state and the viewer for each role', async () => {
    const visitor = await as('visitor');
    expect.soft(visitor.member).toBeNull();
    expect.soft(await d.api.getAccountSession()).toBeNull();
    for (const [who, role] of [['admin', 'super_admin'], ['mod', 'moderator'], ['ana', 'member'], ['ben', 'member']] as const) {
      const v = await as(who);
      expect.soft(v.member, `${who} viewer`).toMatchObject({ id: seed!.people[who].id, handle: seed!.people[who].handle, displayName: seed!.people[who].name, platformRole: role });
      clean(`${who} viewer`, v);
      const session = await d.api.getAccountSession();
      expect.soft(session, `${who} account session`).toBeTruthy();
      clean(`${who} account session`, session);
    }
    const ana = await as('ana');
    expect.soft(ana.spaceIds, 'Ana is in the Crew Room and the Lounge').toEqual(expect.arrayContaining([seed!.spaceId, seed!.lounge]));
    const mod = await as('mod');
    expect.soft(mod.moderatedSpaceIds, 'the moderator moderates the Crew Room').toContain(seed!.spaceId);
    await as('ana');
    const settings = await d.api.getMySettings(ana);
    expect.soft(settings).toBeTruthy();
    clean('settings', settings);
    const onboarding = await d.api.getOnboarding(ana);
    expect.soft(onboarding).toBeTruthy();
    clean('onboarding', onboarding);
    const page = await d.api.getProfilePage(ana, seed!.people.ben.handle);
    expect.soft(page, 'Ben’s profile page').toBeTruthy();
    clean('profile page', page);
  });

  it('feed: read, post, comment, react, report, and the moderation queue', async () => {
    const ana = await as('ana');
    const feed = await d.api.getFeed(ana);
    expect.soft(feed.length, 'feed has the seeded posts').toBeGreaterThanOrEqual(2);
    const seeded = feed.find((f) => f.post.id === seed!.postId);
    expect.soft(seeded, 'Ana’s Space post is in her feed').toBeTruthy();
    expect.soft(seeded?.author, 'post author card').toMatchObject({ id: seed!.people.ana.id, handle: seed!.people.ana.handle });
    // Supabase's twin shapes reactions as base counts of 0 plus who reacted (reactedBy); the screen adds them up.
    expect.soft(seeded?.post).toMatchObject({ spaceId: seed!.spaceId, createdAt: isoish, reactions: { applause: 0, insight: 0, heart: 0 } });
    expect.soft(seeded?.post.reactedBy?.applause, 'the moderator’s applause').toEqual([seed!.people.mod.id]);
    expect.soft(seeded?.post.comments?.length, 'Ben’s comment comes with the post').toBeGreaterThanOrEqual(1);
    expect.soft(seeded?.space?.id, 'the Space card comes with the post').toBe(seed!.spaceId);
    clean('feed', feed);
    const spaceFeed = await d.api.getFeed(ana, seed!.spaceId);
    expect.soft(spaceFeed.map((f) => f.post.id)).toContain(seed!.postId);
    const one = await d.api.getPost(ana, seed!.postId);
    expect.soft(one?.post.id).toBe(seed!.postId);

    const made = okValue('createPost', await d.api.createPost(ana, { body: 'Rehearsal post from Ana.', audience: seed!.spaceId }));
    expect.soft(made).toMatchObject({ id: expect.any(String), authorId: seed!.people.ana.id, spaceId: seed!.spaceId, createdAt: isoish });
    clean('createPost', made);
    const ben = await as('ben');
    const comment = okValue('addComment', await d.api.addComment(ben, made.id, 'Nice one.'));
    expect.soft(comment).toMatchObject({ id: expect.any(String), authorId: seed!.people.ben.id, createdAt: isoish });
    const reacted = okValue('toggleReaction', await d.api.toggleReaction(ben, made.id, 'heart'));
    expect.soft(reacted?.reactedBy?.heart, 'heart counted').toEqual([seed!.people.ben.id]);
    clean('toggleReaction', reacted);
    okValue('reportContent', await d.api.reportContent(ben, { postId: made.id, reason: 'spam' }));
    refused('reportContent twice', await d.api.reportContent(ben, { postId: made.id, reason: 'spam' }));
    refused('reportContent own post', await d.api.reportContent(ben, { postId: seed!.otherPostId, reason: 'spam' }));
    refused('addComment on a post that isn’t there', await d.api.addComment(ben, crypto.randomUUID(), 'Hello?'));
    refused('addComment empty (checked in the app)', await d.api.addComment(ben, made.id, '   '));

    expect.soft(await d.api.getModerationQueue(ben), 'a member gets no queue').toBeNull();
    const mod = await as('mod');
    const queue = await d.api.getModerationQueue(mod);
    expect.soft(queue, 'the moderator’s queue').toBeTruthy();
    expect.soft(queue?.length, 'the report is in the queue').toBeGreaterThanOrEqual(1);
    clean('moderation queue', queue);

    const visitor = await as('visitor');
    refused('visitor createPost', await d.api.createPost(visitor, { body: 'hi', audience: 'members' }));
    const publicFeed = await d.api.getFeed(visitor);
    expect.soft(Array.isArray(publicFeed), 'a visitor’s feed is a list').toBe(true);
  });

  it('Spaces: list, detail, members, join and leave, the directory', async () => {
    const ana = await as('ana');
    const spaces = await d.api.getSpaces(ana);
    expect.soft(spaces.map((s) => s.id)).toEqual(expect.arrayContaining([seed!.spaceId, seed!.lounge]));
    const crew = spaces.find((s) => s.id === seed!.spaceId);
    expect.soft(crew, 'Crew Room card').toMatchObject({ slug: expect.any(String), name: 'Crew Room', visibility: 'members', memberCount: expect.any(Number) });
    clean('getSpaces', spaces);
    const detail = await d.api.getSpace(ana, crew?.slug ?? 'crew-room');
    expect.soft(detail, 'Space detail').toBeTruthy();
    clean('getSpace', detail);
    const members = await d.api.getSpaceMembers(ana, seed!.spaceId);
    expect.soft(members?.map((m) => m.id), 'Space members').toEqual(expect.arrayContaining([seed!.people.ana.id, seed!.people.ben.id, seed!.people.mod.id]));
    clean('getSpaceMembers', members);

    // joinSpace/leaveSpace answer the Space without its member count, as Supabase's SPACE_SELECT did; the list has it.
    const count = async () => (await d.api.getSpaces(await as('admin'))).find((s) => s.id === seed!.spaceId)?.memberCount;
    const before = await count();
    const joined = okValue('joinSpace', await d.api.joinSpace(await as('admin'), seed!.spaceId));
    expect.soft(joined, 'joined').toMatchObject({ id: seed!.spaceId, name: 'Crew Room' });
    expect.soft(await count(), 'counted after joining').toBe((before ?? 0) + 1);
    const left = okValue('leaveSpace', await d.api.leaveSpace(await as('admin'), seed!.spaceId));
    expect.soft(left, 'left').toMatchObject({ id: seed!.spaceId });
    expect.soft(await count(), 'back after leaving').toBe(before);
    refused('leaving the Lounge', await d.api.leaveSpace(await as('ana'), seed!.lounge));
    const visitor = await as('visitor');
    refused('visitor joinSpace', await d.api.joinSpace(visitor, seed!.spaceId));

    const dir = await d.spacesDir.getSpaceDirectory(await as('ana'));
    expect.soft(dir.length, 'Space directory').toBeGreaterThanOrEqual(1);
    clean('getSpaceDirectory', dir);
    await d.spacesDir.markSpaceRead(await as('ana'), seed!.spaceId);
    const invites = await d.spacesDir.getMySpaceInvites(await as('ana'));
    expect.soft(Array.isArray(invites)).toBe(true);
  });

  it('people and the directory', async () => {
    const ana = await as('ana');
    const members = await d.api.getMembers({}, ana);
    expect.soft(members.map((m) => m.id), 'member list').toEqual(expect.arrayContaining([seed!.people.ben.id]));
    clean('getMembers', members);
    const byIds = await d.api.getMembersByIds([seed!.people.ben.id, seed!.people.mod.id]);
    expect.soft(byIds.map((m) => m.handle).sort()).toEqual([seed!.people.ben.handle, seed!.people.mod.handle].sort());
    expect.soft(Array.isArray(await d.directory.getSpotlight(ana))).toBe(true);
    expect.soft(Array.isArray(await d.directory.getSavedMembers(ana))).toBe(true);
    const avail = await d.directory.getMyAvailability(ana);
    clean('getMyAvailability', avail);
    expect.soft(await d.api.listAllMembers(ana), 'a member can’t list every member').toBeNull();
    const all = await d.api.listAllMembers(await as('admin'));
    expect.soft(all?.length, 'the Super Admin’s member list').toBeGreaterThanOrEqual(4);
    clean('listAllMembers', all);
  });

  it('messages and the Lounge', async () => {
    const ana = await as('ana');
    expect.soft(d.collab.messageAccess(ana), 'messageAccess answers synchronously, on for a member').toEqual({ canUse: true });
    expect.soft(await d.collab.canMessage(ana, seed!.people.ben.id), 'they share a Space').toBe(true);
    const convs = await d.collab.listConversations(ana);
    const conv = convs.find((c) => c.id === seed!.conversationId);
    expect.soft(conv, 'the seeded conversation').toMatchObject({ member: { id: seed!.people.ben.id, handle: seed!.people.ben.handle }, lastBody: 'Sure, Saturday 9am?', lastFromMe: false, lastMessageAt: isoish, canReply: true });
    clean('listConversations', convs);
    const open = await d.collab.getConversation(ana, seed!.conversationId);
    expect.soft(open?.messages.length, 'both messages').toBe(2);
    clean('getConversation', open);
    expect.soft(await d.collab.conversationWith(ana, seed!.people.ben.id)).toBe(seed!.conversationId);
    expect.soft(typeof (await d.collab.unreadMessageCount(ana))).toBe('number');
    await d.collab.markConversationRead(ana, seed!.conversationId);
    expect.soft(await d.collab.unreadMessageCount(ana), 'read after opening').toBe(0);
    expect.soft(okValue('sendMessage', await d.collab.sendMessage(ana, seed!.people.ben.id, 'See you Saturday.'))).toBe(seed!.conversationId);
    refused('sendMessage to yourself', await d.collab.sendMessage(ana, seed!.people.ana.id, 'hi'));
    refused('sendMessage empty', await d.collab.sendMessage(ana, seed!.people.ben.id, ''));
    expect.soft(await d.collab.blockedMembers(ana)).toEqual([]);

    const lounge = await d.collab.listLounge(ana);
    expect.soft(lounge.find((m) => m.body === 'Hi all, new here!'), 'Ben’s Lounge message').toMatchObject({ author: { id: seed!.people.ben.id }, createdAt: isoish, hidden: false });
    clean('listLounge', lounge);
    const posted = okValue('postLounge', await d.collab.postLounge(ana, 'Hello from Ana'));
    expect.soft(posted).toEqual(expect.any(String));
    const bensMsg = lounge.find((m) => m.body === 'Hi all, new here!');
    if (bensMsg) okValue('reportMessage', await d.collab.reportMessage(ana, { loungeMessageId: bensMsg.id, reason: 'spam' }));
    expect.soft(await d.collab.chatReportQueue(ana), 'a member sees no chat reports').toEqual([]);
    const mod = await as('mod');
    const reports = await d.collab.chatReportQueue(mod);
    expect.soft(reports.length, 'the moderator sees the chat report').toBeGreaterThanOrEqual(1);
    clean('chatReportQueue', reports);
    const visitor = await as('visitor');
    expect.soft(await d.collab.listConversations(visitor), 'a visitor has no conversations').toEqual([]);
  });

  it('notifications', async () => {
    const ana = await as('ana');
    const notes = await d.api.getNotifications(ana);
    expect.soft(notes.length, 'Ben’s comment and the reaction made notices').toBeGreaterThanOrEqual(1);
    expect.soft(notes[0]).toMatchObject({ id: expect.any(String), kind: expect.any(String), createdAt: isoish, read: false });
    clean('getNotifications', notes);
    const unread = await d.api.getUnreadNotificationCount(ana);
    expect.soft(unread, 'unread count').toBeGreaterThanOrEqual(1);
    okValue('markNotificationsRead', await d.api.markNotificationsRead(ana));
    expect.soft(await d.api.getUnreadNotificationCount(await as('ana'))).toBe(0);
    // Supabase answered a visitor's notifications read with no rows (row rules); the screens expect a list, not a throw.
    const visitorNotes = await d.api.getNotifications(await as('visitor')).catch((e: Error) => `threw: ${e.message}`);
    expect.soft(visitorNotes, 'a visitor has none (an empty list, as on Supabase)').toEqual([]);
  });

  it('events and RSVPs', async () => {
    const ana = await as('ana');
    const events = await d.api.getEvents();
    expect.soft(events.find((e) => e.id === seed!.eventId), 'getEvents has the meetup').toMatchObject({ title: 'Monthly Crew Meetup' });
    clean('getEvents', events);
    const dir = await d.eventsDir.getEventDirectory(ana);
    expect.soft(dir.find((e) => (e as { id?: string; event?: { id: string } }).id === seed!.eventId || (e as { event?: { id: string } }).event?.id === seed!.eventId), 'event directory has the meetup').toBeTruthy();
    clean('getEventDirectory', dir);
    expect.soft(await d.eventsDir.myEventHostMode(ana)).toEqual(expect.any(String));
    const before = await d.community.getAttendance(ana, seed!.eventId);
    expect.soft(before, 'attendance').toBeTruthy();
    clean('getAttendance', before);
    expect.soft(okValue('setRsvp going', await d.community.setRsvp(ana, seed!.eventId, 'going'))).toBe('going');
    const after = await d.community.getAttendance(await as('ana'), seed!.eventId);
    expect.soft(after, 'Ana counted as going').toMatchObject({ mine: 'going' });
    clean('getAttendance after', after);
    expect.soft(okValue('setRsvp cancel', await d.community.setRsvp(await as('ana'), seed!.eventId, null))).toBeNull();
    refused('visitor setRsvp', await d.community.setRsvp(await as('visitor'), seed!.eventId, 'going'));
  });

  it('projects and listings', async () => {
    const ana = await as('ana');
    const dir = await d.projectsDir.getProjectDirectory(ana);
    const p = dir.find((x) => (x as { id?: string }).id === seed!.projectId);
    // Directory entries carry no title (the cards take it from the project itself), as on Supabase.
    expect.soft(p, 'project directory has Night Bus').toMatchObject({ stageKey: 'pre_production', format: 'Short', teamSize: 1, createdAt: isoish });
    clean('getProjectDirectory', dir);
    const detail = await d.collab.getProjectDetail(ana, seed!.projectId);
    expect.soft(detail, 'project detail').toBeTruthy();
    clean('getProjectDetail', detail);
    expect.soft(okValue('toggleProjectInterest', await d.projectsDir.toggleProjectInterest(ana, seed!.projectId))).toBe(true);
    expect.soft(typeof (await d.projectsDir.canCreateProjects(ana))).toBe('boolean');
    refused('visitor toggleProjectInterest', await d.projectsDir.toggleProjectInterest(await as('visitor'), seed!.projectId));
    const calls = await d.collab.listCastingCalls(await as('ana'));
    expect.soft(Array.isArray(calls)).toBe(true);
    const jobs = await d.collab.listJobs(ana);
    expect.soft(Array.isArray(jobs)).toBe(true);
    const access = d.collab.postingAccess(ana);
    expect.soft(access, 'postingAccess answers synchronously').toBeTruthy();
    const mine = await d.collab.listMyPostings(ana);
    expect.soft(mine).toBeTruthy();
    clean('listMyPostings', mine);
  });

  it('challenges', async () => {
    const ana = await as('ana');
    const access = await d.challenges.challengesAccess(ana);
    expect.soft(access, 'Challenges on for a member').toMatchObject({ on: true, visible: true, canEnter: true, staff: false });
    clean('challengesAccess', access);
    const list = await d.challenges.listChallenges(ana);
    const c = list.find((x) => x.id === seed!.challengeId);
    expect.soft(c, 'the weekly challenge').toMatchObject({ title: 'Weekly One-Location Challenge', kind: 'weekly' });
    clean('listChallenges', list);
    const one = c ? await d.challenges.getChallenge(ana, c.slug) : null;
    expect.soft(one?.id, 'getChallenge by slug').toBe(seed!.challengeId);
    expect.soft(await d.challenges.listChallengeEntries(ana, seed!.challengeId)).toEqual([]);
    const draft = { title: 'Members Cannot Make This', kind: 'weekly', summary: 'A challenge a member tries to make.', brief: '', rules: '', prize: '',
      kickoffAt: new Date(Date.now() + 86400e3).toISOString(), productionStartsAt: '', productionEndsAt: new Date(Date.now() + 3 * 86400e3).toISOString(),
      deadlineAt: '', screeningAt: '', kickoffLocation: 'Online', screeningLocation: 'Online', published: true };
    refused('member saveChallenge', await d.challenges.saveChallenge(ana, null, draft as never));
  });

  it('live (read only)', async () => {
    const ana = await as('ana');
    const access = await d.live.liveAccess(ana, seed!.spaceId);
    expect.soft(access).toBeTruthy();
    clean('liveAccess', access);
    expect.soft(Array.isArray(await d.live.liveNow(ana))).toBe(true);
    expect.soft(Array.isArray(await d.live.liveStatus(ana))).toBe(true);
    expect.soft(await d.live.spaceSessions(ana, seed!.spaceId)).toEqual([]);
    const meet = await d.live.meetingAccess(ana, seed!.spaceId);
    expect.soft(meet).toBeTruthy();
    clean('meetingAccess', meet);
    expect.soft(await d.live.spaceMeetings(ana, seed!.spaceId)).toEqual([]);
    expect.soft(await d.live.liveUsage(ana), 'a member sees no usage').toBeNull();
  });

  it('admin: module switches and the audit log as Super Admin', async () => {
    const admin = await as('admin');
    const settings = await d.api.getAdminSettings(admin);
    expect.soft(settings?.modules.length, 'module list').toBeGreaterThan(10);
    expect.soft(settings?.spaces.some((s) => s.space.id === seed!.spaceId), 'Crew Room in Space settings').toBe(true);
    clean('getAdminSettings', settings);
    okValue('setCommunityModule off', await d.api.setCommunityModule(admin, 'connections', false));
    const off = await d.api.getAdminSettings(await as('admin'));
    expect.soft(off?.modules.find((m) => m.id === 'connections')?.on, 'switched off').toBe(false);
    okValue('setCommunityModule on', await d.api.setCommunityModule(await as('admin'), 'connections', true));
    const log = await d.api.getAuditLog(await as('admin'));
    expect.soft(log?.some((l) => /Crew Room/.test(l.summary)), 'audit has the Space').toBe(true);
    expect.soft(log?.some((l) => /connections|Connections/.test(l.summary + JSON.stringify(l.after ?? ''))), 'audit has the switch').toBe(true);
    expect.soft(log?.[0]).toMatchObject({ id: expect.any(String), at: isoish, summary: expect.any(String) });
    clean('getAuditLog', log);
    const ana = await as('ana');
    expect.soft(await d.api.getAdminSettings(ana), 'a member gets no settings').toBeNull();
    expect.soft(await d.api.getAuditLog(ana), 'a member gets no audit log').toBeNull();
    refused('member setCommunityModule', await d.api.setCommunityModule(ana, 'connections', false));
  });

  it('support chat', async () => {
    const help = await d.operations.getHelpPage();
    expect.soft(help).toBeTruthy();
    clean('getHelpPage', help);
    const ana = await as('ana');
    const started = okValue('startSupportChat', await d.operations.startSupportChat(ana, 'How do I change my handle?'));
    expect.soft(started, 'the new chat with its messages').toMatchObject({ id: expect.any(String), memberId: seed!.people.ana.id, status: 'open', messages: expect.arrayContaining([expect.objectContaining({ kind: 'member' })]) });
    clean('startSupportChat', started);
    const chatId = started?.id ?? '';
    const mine = await d.operations.listMySupportChats(ana);
    expect.soft(mine.map((c) => c.id), 'my chats').toContain(chatId);
    const open = await d.operations.getSupportChat(ana, chatId);
    expect.soft(open, 'the chat with its messages').toBeTruthy();
    clean('getSupportChat', open);
    okValue('sendSupportMessage', await d.operations.sendSupportMessage(ana, chatId, 'Thanks!'));
    // As on Supabase (row rules): a member's "inbox" holds only their own chats; the mock answered null.
    const own = await d.operations.supportInbox(ana);
    expect.soft(own?.every((c) => c.memberId === seed!.people.ana.id), 'a member sees only their own chats').toBe(true);
    const admin = await as('admin');
    const inbox = await d.operations.supportInbox(admin);
    expect.soft(inbox?.map((c) => c.id), 'the team’s inbox').toContain(chatId);
    clean('supportInbox', inbox);
    okValue('closeSupportChat', await d.operations.closeSupportChat(await as('ana'), chatId));
  });

  it('billing summary (billing off), community stats, onboarding cards and media checks', async () => {
    const ana = await as('ana');
    const summary = await d.billing.getBillingSummary(ana);
    expect.soft(summary, 'billing summary').toMatchObject({ tier: expect.any(String), billingConnected: false });
    clean('getBillingSummary', summary);
    expect.soft(Array.isArray(await d.billing.getTierPlans())).toBe(true);

    const stats = await d.api.getCommunityStats();
    expect.soft(stats, 'community stats').toMatchObject({ members: expect.any(Number), projects: expect.any(Number), upcomingEvents: expect.any(Number) });
    clean('getCommunityStats', stats);

    expect.soft(await d.onboarding.listOnboardingSignups(ana), 'a member sees no onboarding cards (Supabase: none under the row rules)').toEqual([]);
    const cards = await d.onboarding.listOnboardingSignups(await as('admin'));
    expect.soft(Array.isArray(cards), 'the Super Admin’s onboarding cards').toBe(true);

    const yt = await d.api.checkVideoLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect.soft(yt, 'a YouTube link checks out').toMatchObject({ ok: true, site: expect.any(String) });
    const bad = await d.api.checkVideoLink('https://example.com/not-a-video');
    expect.soft(bad).toMatchObject({ ok: false, error: expect.any(String) });
    const adapter = d.api.uploadAdapterFor({ purpose: 'post' });
    expect.soft(typeof adapter.upload, 'an upload adapter (the upload itself needs the media Worker and R2)').toBe('function');
  });

  // On a D1 that has no community_modules rows (0001-0006 make none; Supabase's migrations seeded them), the app reads a
  // missing switch as on (adminStore: !MODULES_OFF_BY_DEFAULT) while the data service ports private.challenges_on /
  // connections_on and friends, which read it as off. Only checked when the seed was made with --no-module-rows.
  it.skipIf(seed?.moduleRows !== false)('module switches with no rows: the app and the data service agree', async () => {
    const ana = await as('ana');
    const access = await d.challenges.challengesAccess(ana);
    const list = await d.challenges.listChallenges(ana);
    expect.soft({ appSaysOn: access.on, listed: list.length }, 'Challenges: the app shows the module, so the list should have the challenge')
      .toEqual({ appSaysOn: true, listed: 1 });
  });

  // Who's online (the presence Durable Object over a WebSocket) runs in presenceRehearsal.node.test.ts: jsdom's Event
  // can't be dispatched by Node's WebSocket, so that one runs in plain Node.

  it('no function a journey used refused with NotOnCloudflareYet or threw', () => {
    console.info(`[rehearsal] ${used.size} public functions called:\n  ${[...used].sort().join('\n  ')}`);
    if (threw.length) console.info(`[rehearsal] threw:\n  ${threw.join('\n  ')}`);
    if (process.env.REHEARSAL_DUMP) writeFileSync(process.env.REHEARSAL_DUMP, JSON.stringify(results, (_k, v) => (typeof v === 'function' ? '[function]' : v), 2));
    expect([...notMoved]).toEqual([]);
    expect(threw).toEqual([]);
  });
});
