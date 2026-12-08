import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildViewer, createPost } from '@/core/api/mockApi';
import { eventStore } from '@/core/api/eventStore';
import { adminStore } from '@/core/api/adminStore';
import { useSettingsStore, settingsFor } from '@/core/settings/settingsStore';
import * as c from './mockCommunity';
import { googleCalendarUrl, icsFor } from './calendar';
import { timeUntil } from '@/features/community/time';

const as = (id: string | null) => buildViewer(id);

describe('tags, search and saved posts', () => {
  it('finds #tags in a post, but not in links', () => {
    expect(c.tagsIn('Wrapped! #IndieFilm #shorts see example.com/#anchor and #a')).toEqual(['indiefilm', 'shorts']);
  });

  it('search covers what each person may see; members, events and resources need a sign-in', async () => {
    const member = await c.search(as('m-maya'), 'lens');
    expect(member.events?.length).toBeGreaterThan(0);
    const visitor = await c.search(as(null), 'Maya');
    expect(visitor.members).toBeUndefined();
    expect(await c.search(as('m-maya'), 'a')).toEqual({ query: 'a' });
  });

  it('saves and unsaves; nobody else sees your saves', async () => {
    expect((await c.setSaved(as('m-maya'), 'p1', true)).ok).toBe(true);
    expect(await c.savedPostIds(as('m-maya'))).toEqual(['p1']);
    expect(await c.savedPostIds(as('m-sam'))).toEqual([]);
    await c.setSaved(as('m-maya'), 'p1', false);
    expect(await c.savedPostIds(as('m-maya'))).toEqual([]);
    expect((await c.setSaved(as(null), 'p1', true)).ok).toBe(false);
  });
});

describe('RSVPs and the waitlist', () => {
  // Keep registration tests independent of the calendar date on the CI runner.
  beforeEach(() => {
    const event = eventStore.byId('e5')!;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(Date.parse(event.startsAt) - 24 * 60 * 60 * 1000));
  });
  afterEach(() => vi.useRealTimers());

  it('a full event waitlists, and a freed place moves the first person up', async () => {
    const ev = eventStore.byId('e5')!; // not a Lab event: those take RSVPs from the Lab only
    expect((await c.setEventRegistration(as('m-sam'), ev.id, { capacity: 1, registrationRequired: false, registrationClosesAt: null })).ok).toBe(true);
    expect(await c.setRsvp(as('m-maya'), ev.id, 'going')).toMatchObject({ ok: true, value: 'going' });
    expect(await c.setRsvp(as('m-theo'), ev.id, 'going')).toMatchObject({ ok: true, value: 'waitlist' });
    expect((await c.getAttendance(as('m-theo'), ev.id))).toMatchObject({ going: 1, waitlist: 1, mine: 'waitlist' });
    await c.setRsvp(as('m-maya'), ev.id, null);
    expect((await c.getAttendance(as('m-theo'), ev.id))?.mine).toBe('going');
  });

  it('workshops take sign-ups, not “interested”, and close on time', async () => {
    const ev = eventStore.byId('e5')!; // not a Lab event: those take RSVPs from the Lab only
    await c.setEventRegistration(as('m-joseph'), ev.id, { capacity: null, registrationRequired: true, registrationClosesAt: new Date(Date.now() - 60_000).toISOString() });
    expect((await c.setRsvp(as('m-maya'), ev.id, 'interested')).ok).toBe(false);
    expect(await c.setRsvp(as('m-maya'), ev.id, 'going')).toMatchObject({ ok: false, errors: ['Sign-ups for this workshop have closed.'] });
    expect((await c.setEventRegistration(as('m-maya'), ev.id, { capacity: 5, registrationRequired: false, registrationClosesAt: null })).ok).toBe(false);
  });

  it('makes calendar links', () => {
    const ev = { id: 'e1', title: 'Night shoot, Brooklyn', startsAt: '2026-11-19T23:00:00Z', location: 'Brooklyn, NY', summary: 'Bring a light; we bring coffee.' };
    const ics = icsFor(ev);
    expect(ics).toContain('DTSTART:20261119T230000Z');
    expect(ics).toContain('DTEND:20261120T010000Z');
    expect(ics).toContain('SUMMARY:Night shoot\\, Brooklyn');
    expect(googleCalendarUrl(ev)).toContain('dates=20261119T230000Z%2F20261120T010000Z');
  });
});

describe('Actors & Crew', () => {
  it('Talent tier and up can be listed; Filmmaker and up search', () => {
    expect(c.talentAccess(as('m-maya'))).toMatchObject({ canList: true, canSearch: false });
    expect(c.talentAccess(as('m-rosa'))).toMatchObject({ canSearch: true });
    expect(c.talentAccess(as('m-sam'))).toMatchObject({ canList: false });
  });

  it('actors and crew land on their own tabs, with only their own details', async () => {
    expect(await c.findTalent(as('m-maya'), 'actors')).toBeNull();
    const actors = (await c.findTalent(as('m-rosa'), 'actors'))!;
    expect(actors.map((r) => r.member.id)).toEqual(expect.arrayContaining(['m-theo', 'm-june']));
    expect(actors.every((r) => r.listing.dayRate === '' && r.listing.gear.length === 0)).toBe(true);
    const crew = (await c.findTalent(as('m-rosa'), 'crew', { skill: 'aputure' }))!;
    expect(crew.map((r) => r.member.id)).toEqual(['m-luis']);
    expect(crew[0]!.listing.dayRate).toBe('$450');
  });

  it('a hidden listing drops out, and contact is once a day per member', async () => {
    const mine = (await c.getMyListing(as('m-maya')))!;
    await c.saveMyListing(as('m-maya'), { ...mine, listed: false });
    expect((await c.findTalent(as('m-rosa'), 'crew'))!.map((r) => r.member.id)).not.toContain('m-maya');
    expect((await c.contactListing(as('m-rosa'), 'm-luis', { project: 'Tráfico', message: 'Night exteriors in May, three days.' })).ok).toBe(true);
    expect((await c.contactListing(as('m-rosa'), 'm-luis', { project: '', message: 'Another note for the same week.' })).ok).toBe(false);
    expect((await c.myContacts(as('m-luis')))[0]).toMatchObject({ project: 'Tráfico' });
  });

  it('checks a listing before saving it', () => {
    expect(c.listingProblems({ ...baseListing(), playingAgeMin: 40, playingAgeMax: 30 })).toContain('The youngest playing age comes first.');
    expect(c.listingProblems({ ...baseListing(), reelUrl: 'vimeo.com/1' })).toContain('Reel links start with https://.');
  });
});

function baseListing() {
  return { listed: true, headline: '', availability: 'open' as const, availableFrom: null, travel: 'local' as const, skills: [], reelUrl: null, playingAgeMin: null, playingAgeMax: null, unionStatus: null, experience: null, gear: [], dayRate: '' };
}

describe('polls and questions', () => {
  it('one vote each, changeable; results show after voting', async () => {
    const post = await createPost(as('m-maya'), { body: 'Which night for the screening?', audience: 'members' });
    if (!post.ok) throw new Error('no post');
    expect((await c.createPoll(as('m-sam'), post.value.id, ['Thu', 'Fri'], null)).ok).toBe(false);
    expect((await c.createPoll(as('m-maya'), post.value.id, ['Thursday', 'Friday'], null)).ok).toBe(true);
    expect(await c.getPoll(as('m-sam'), post.value.id)).toMatchObject({ showingResults: false, total: null });
    await c.voteInPoll(as('m-sam'), post.value.id, 0);
    await c.voteInPoll(as('m-sam'), post.value.id, 1);
    expect(await c.getPoll(as('m-sam'), post.value.id)).toMatchObject({ total: 1, mine: 1 });
    expect(c.pollProblems(['Only one'], null)).toContain('A poll needs 2 to 10 choices.');
  });

  it('the asker chooses the best answer', async () => {
    const post = await createPost(as('m-maya'), { body: 'Best budget lav mic?', audience: 'members' });
    if (!post.ok) throw new Error('no post');
    expect((await c.askQuestion(as('m-maya'), post.value.id)).ok).toBe(true);
    const { addComment } = await import('@/core/api/mockApi');
    const answer = await addComment(as('m-sam'), post.value.id, 'Deity W.Lav');
    if (!answer.ok) throw new Error('no answer');
    expect((await c.voteAnswer(as('m-sam'), post.value.id, answer.value.id, true)).ok).toBe(false);
    await c.voteAnswer(as('m-maya'), post.value.id, answer.value.id, true);
    expect((await c.chooseBestAnswer(as('m-theo'), post.value.id, answer.value.id)).ok).toBe(false);
    await c.chooseBestAnswer(as('m-maya'), post.value.id, answer.value.id);
    expect(await c.getQuestion(as('m-maya'), post.value.id)).toMatchObject({ bestAnswerId: answer.value.id, votes: { [answer.value.id]: { count: 1, mine: true } } });
  });
});

describe('library, discussions, Discover and who’s online', () => {
  it('opens files from Storyteller up; the team adds versions', async () => {
    const free = (await c.listResources(as('m-theo')))!;
    expect(free.find((r) => r.title === 'Sweat Equity Agreement')).toMatchObject({ canOpen: false, versions: [] });
    const storyteller = (await c.listResources(as('m-sam')))!;
    expect(storyteller.find((r) => r.title === 'Sweat Equity Agreement')?.canOpen).toBe(true);
    expect((await c.addResource(as('m-maya'), { title: 'Budget', description: '', categoryId: 'budgets', minTier: null, linkUrl: 'https://example.com/b', fileName: '', note: '' })).ok).toBe(false);
    expect((await c.addResourceVersion(as('m-sam'), 'r-call-sheet', { linkUrl: 'https://example.com/v2', fileName: 'Call sheet v2.xlsx', note: 'Adds a weather line' })).ok).toBe(true);
    expect((await c.listResources(as('m-sam')))!.find((r) => r.id === 'r-call-sheet')?.currentVersion).toBe(2);
  });

  it('discussions have a title and use their Space’s categories', async () => {
    const cat = await c.addDiscussionCategory(as('m-joseph'), 'space-crew', 'Gear');
    expect(cat.ok).toBe(true);
    expect((await c.addDiscussionCategory(as('m-theo'), 'space-crew', 'Other')).ok).toBe(false);
    expect(c.discussionProblems({ title: 'Hi', body: '', categoryId: null })).toHaveLength(2);
  });

  it('only the Super Admin arranges Discover, up to 8 sections shown, and it’s logged', async () => {
    const sections = await c.getDiscoverySettings();
    expect((await c.saveDiscoverySettings(as('m-maya'), sections)).ok).toBe(false);
    expect((await c.saveDiscoverySettings(as('m-joseph'), [{ ...sections[0]!, title: 'Start here' }, ...sections.slice(1)])).ok).toBe(true);
    expect(adminStore.audit().at(-1)?.summary).toBe('Changed the Discovery sections');
  });

  it('members near you come from the city each member shows', async () => {
    const near = await c.membersNear(as('m-joseph'));
    expect(near.map((m) => m.id)).toContain('m-amara');
    useSettingsStore.getState().update('m-amara', (s) => ({ ...s, privacy: { ...s.privacy, showLocation: false } }));
    expect((await c.membersNear(as('m-joseph'))).map((m) => m.id)).not.toContain('m-amara');
  });

  it('the online dot follows each member’s switch', () => {
    expect(c.onlineMemberIds('m-joseph').has('m-maya')).toBe(true);
    useSettingsStore.getState().update('m-maya', (s) => ({ ...s, privacy: { ...s.privacy, showOnline: false } }));
    expect(settingsFor(useSettingsStore.getState().byMember, 'm-maya').privacy.showOnline).toBe(false);
    expect(c.onlineMemberIds('m-joseph').has('m-maya')).toBe(false);
  });

  it('says when something closes', () => {
    const now = Date.parse('2026-11-13T12:00:00Z');
    expect(timeUntil('2026-11-13T12:30:00Z', now)).toBe('in 30 minutes');
    expect(timeUntil('2026-11-14T12:00:00Z', now)).toBe('in 24 hours');
    expect(timeUntil('2026-11-20T12:00:00Z', now)).toBe('in 7 days');
  });
});
