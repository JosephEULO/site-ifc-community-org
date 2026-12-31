/**
 * Chapters (Joey, Nov 18; Nov 20: ten chapters, each its own site, module switches per chapter, guest preview): the
 * rules (portable, so they can move to a Worker) and the preview's store, which keeps the same rules as the data Worker (migration 0029).
 */
import { describe, expect, it } from 'vitest';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore, spaceStore } from '@/core/api/adminStore';
import {
  CHAPTER_LANGUAGES, addCoordinator, canEditChapterPage, canJoinChapter, canJoinChapters, canManageChapters, canSeeChapter, canSeeChapters, chapterModuleOn,
  chapterProblems, chaptersOf, draftOf, listChapterAccess, placeInArea, setChapterAccess, takesPartIn, addChapterArea, removeChapterArea, getChapter, guestsMayPreview, isChapterSubdomain, joinChapter, leaveChapter, listChapters, moveChapter,
  openDemoChapters, removeChapter, removeCoordinator, saveChapter, setChapterArchived, setChapterModule, slugFor, type ChapterDraft,
} from './index';
import { resetDemoChapters } from './mockChapters';
import { SEEDED_CHAPTERS, TESTVILLE_AREA, TESTVILLE_SLUG, addTestville } from '@/test/chapterFixtures';

const as = (id: string | null) => buildViewer(id);
const admin = () => as('m-joseph');
const maya = () => as('m-maya');
const sam = () => as('m-sam');
const on = (yes = true) => adminStore.replaceModules({ chapters: yes });
const draft: ChapterDraft = {
  slug: 'boston', name: 'Boston', area: 'Boston, MA', description: '', spaceId: null, timeZone: 'America/New_York', language: 'en', isOpen: false, guestPreview: false,
};
// Joey's ten as migration 0029 seeds them; tests work on Testville (src/test/chapterFixtures.ts), never on a real chapter.
const TEN = SEEDED_CHAPTERS.map((c) => c.name);
const SLUGS = SEEDED_CHAPTERS.map((c) => c.slug);

describe('chapter rules', () => {
  it('shows chapters to everyone once on, and only to the Super Admin while off', () => {
    expect(canSeeChapters(admin(), false)).toBe(true);
    for (const v of [maya(), sam(), as(null)]) expect(canSeeChapters(v, false)).toBe(false);
    for (const v of [maya(), as(null)]) expect(canSeeChapters(v, true)).toBe(true);
  });

  it('shows a closed chapter only to the Super Admin and its coordinators', () => {
    const closed = { coordinatorIds: ['m-maya'], isOpen: false };
    expect(canSeeChapter(admin(), closed, false)).toBe(true);
    expect(canSeeChapter(maya(), closed, true)).toBe(true);
    expect(canSeeChapter(maya(), closed, false)).toBe(false);
    for (const v of [sam(), as(null)]) expect(canSeeChapter(v, closed, true)).toBe(false);
    for (const v of [sam(), as(null)]) expect(canSeeChapter(v, { ...closed, isOpen: true }, true)).toBe(true);
  });

  it('lets members join open chapters, and only the Super Admin set chapters up', () => {
    expect(canJoinChapters(maya(), true)).toBe(true);
    expect(canJoinChapters(maya(), false)).toBe(false);
    expect(canJoinChapters(as(null), true)).toBe(false);
    expect(canJoinChapter(maya(), { isOpen: true, takesPart: true }, true)).toBe(true);
    expect(canJoinChapter(maya(), { isOpen: false, takesPart: true }, true)).toBe(false);
    expect(canJoinChapter(maya(), { isOpen: true, takesPart: false }, true)).toBe(false);
    expect(canManageChapters(admin())).toBe(true);
    for (const v of [maya(), sam()]) expect(canManageChapters(v)).toBe(false);
  });

  it('lets a coordinator edit only their own chapter’s page, and only while on', () => {
    const chapter = { coordinatorIds: ['m-maya'] };
    expect(canEditChapterPage(maya(), chapter, true)).toBe(true);
    expect(canEditChapterPage(maya(), chapter, false)).toBe(false);
    expect(canEditChapterPage(sam(), chapter, true)).toBe(false);
    expect(canEditChapterPage(admin(), chapter, false)).toBe(true);
  });

  it('shows a page on a chapter’s site only when its switch is on, and lets guests in only when all three say so', () => {
    expect(chapterModuleOn({ modules: { feed: true } }, 'feed')).toBe(true);
    expect(chapterModuleOn({ modules: { feed: false } }, 'feed')).toBe(false);
    expect(chapterModuleOn({ modules: {} }, 'jobs')).toBe(false);
    expect(chapterModuleOn({ modules: {} }, 'admin')).toBe(true);
    expect(guestsMayPreview({ isOpen: true, guestPreview: true }, true)).toBe(true);
    expect(guestsMayPreview({ isOpen: true, guestPreview: true }, false)).toBe(false);
    expect(guestsMayPreview({ isOpen: false, guestPreview: true }, true)).toBe(false);
    expect(guestsMayPreview({ isOpen: true, guestPreview: false }, true)).toBe(false);
  });

  it('matches a member’s place against the chapter’s places: a city, a whole state, a whole country', () => {
    const testville = [TESTVILLE_AREA];
    const nj = [{ countryCode: 'US', region: 'New Jersey', city: '' }];
    const br = [{ countryCode: 'BR', region: '', city: '' }];
    const paris = [{ countryCode: 'FR', region: 'Île-de-France', city: '' }];
    expect(placeInArea({ countryCode: 'US', region: 'Test State', city: 'testville' }, testville)).toBe(true);
    expect(placeInArea({ countryCode: 'US', region: 'Test State', city: 'Otherton' }, testville)).toBe(false);
    expect(placeInArea({ countryCode: 'US', region: 'New Jersey', city: 'Asbury Park' }, nj)).toBe(true);
    expect(placeInArea({ countryCode: 'US', region: 'Test State', city: 'Jersey City' }, nj)).toBe(false);
    expect(placeInArea({ countryCode: 'BR', region: 'São Paulo', city: 'Campinas' }, br)).toBe(true);
    expect(placeInArea({ countryCode: 'FR', region: 'Ile-de-France', city: 'Montreuil' }, paris)).toBe(true);
    expect(placeInArea(null, br)).toBe(false);
    const ch = { coordinatorIds: ['m-sam'], areas: nj };
    const jc = { countryCode: 'US', region: 'New Jersey', city: 'Jersey City' };
    expect(takesPartIn(maya(), ch, jc, undefined)).toBe(true);
    expect(takesPartIn(maya(), ch, jc, false)).toBe(false);
    expect(takesPartIn(maya(), ch, null, true)).toBe(true);
    expect(takesPartIn(sam(), ch, null, undefined)).toBe(true);
    expect(takesPartIn(admin(), ch, null, undefined)).toBe(true);
    expect(takesPartIn(as(null), ch, jc, true)).toBe(false);
  });

  it('checks names, subdomains, time zones and languages', () => {
    expect(chapterProblems(draft)).toEqual([]);
    expect(chapterProblems({ ...draft, name: 'B' })).toHaveLength(1);
    for (const slug of ['Boston MA', '-boston', 'boston-', 'www', 'api', 'festivals', 'actorsstudio', 'a'.repeat(33), 'são']) expect(chapterProblems({ ...draft, slug })).toHaveLength(1);
    for (const slug of ['testville', 'new-jersey', 'x', 'a'.repeat(32)]) expect(isChapterSubdomain(slug)).toBe(true);
    expect(chapterProblems({ ...draft, description: 'x'.repeat(1001) })).toHaveLength(1);
    expect(chapterProblems({ ...draft, area: 'x'.repeat(81) })).toHaveLength(1);
    expect(chapterProblems({ ...draft, timeZone: 'Mars/Olympus' })).toHaveLength(1);
    expect(chapterProblems({ ...draft, timeZone: 'Test Zone' })).toHaveLength(1);
    expect(chapterProblems({ ...draft, language: 'nl' as ChapterDraft['language'] })).toHaveLength(1);
    for (const language of CHAPTER_LANGUAGES) expect(chapterProblems({ ...draft, language })).toEqual([]);
    expect(slugFor('  São Paulo & Rio! ')).toBe('saopaulorio');
    expect(slugFor('Las Vegas')).toBe('lasvegas');
  });
});

describe('chapters in the preview', () => {
  it('starts with Joey’s ten, in his order, all closed, so only the Super Admin sees them', async () => {
    resetDemoChapters();
    on();
    const all = await listChapters(admin());
    expect(SEEDED_CHAPTERS).toHaveLength(10);
    expect(all.map((c) => c.name)).toEqual(TEN);
    expect(all.map((c) => c.slug)).toEqual(SLUGS);
    expect(all.every((c) => !c.isOpen && !c.guestPreview)).toBe(true);
    expect(all.find((c) => c.slug === 'paris')).toMatchObject({ language: 'fr', timeZone: 'Europe/Paris' });
    expect(all.find((c) => c.slug === 'brazil')).toMatchObject({ language: 'pt', area: 'Countrywide' });
    expect(await listChapters(maya())).toEqual([]);
    expect(await listChapters(as(null))).toEqual([]);
    const testville = await addTestville();
    expect((await joinChapter(maya(), testville.id)).ok).toBe(false);
  });

  it('hides them from members while off, even once open', async () => {
    resetDemoChapters();
    openDemoChapters();
    on(false);
    expect((await listChapters(admin())).map((c) => c.name)).toEqual(TEN);
    expect(await listChapters(maya())).toEqual([]);
  });

  it('lets a member join and leave an open chapter in their area, and shows it on their profile', async () => {
    resetDemoChapters();
    openDemoChapters();
    on();
    // Maya is in Newark, New Jersey: she takes part in New Jersey and visits the rest.
    expect((await joinChapter(maya(), 'chapter-nj')).ok).toBe(true);
    expect((await joinChapter(maya(), 'chapter-chi')).ok).toBe(false);
    expect((await getChapter(maya(), 'chicago'))?.takesPart).toBe(false);
    expect((await getChapter(maya(), 'newjersey'))?.takesPart).toBe(true);
    expect(await chaptersOf(maya(), 'm-maya')).toEqual(['chapter-nj']);
    const nj = await getChapter(maya(), 'newjersey');
    expect(nj).toMatchObject({ joined: true, memberCount: 1, memberIds: ['m-maya'] });
    expect((await getChapter(as(null), 'newjersey'))?.memberIds).toEqual([]);
    expect((await joinChapter(as(null), 'chapter-nj')).ok).toBe(false);
    await leaveChapter(maya(), 'chapter-nj');
    expect(await chaptersOf(maya(), 'm-maya')).toEqual([]);
  });

  it('lets the Super Admin and a coordinator invite a member from elsewhere, take it back, and logs who and when', async () => {
    resetDemoChapters();
    openDemoChapters();
    on();
    expect((await setChapterAccess(sam(), 'chapter-chi', 'm-maya', true)).ok).toBe(false);
    await addCoordinator(admin(), 'chapter-chi', 'm-sam');
    expect((await setChapterAccess(sam(), 'chapter-chi', 'm-maya', true)).ok).toBe(true);
    expect((await joinChapter(maya(), 'chapter-chi')).ok).toBe(true);
    expect(await listChapterAccess(sam(), 'chapter-chi')).toEqual([expect.objectContaining({ profileId: 'm-maya', allowed: true, setBy: 'm-sam' })]);
    expect(await listChapterAccess(maya(), 'chapter-chi')).toEqual([]);
    // A coordinator can't keep a local out; the Super Admin can.
    expect((await setChapterAccess(sam(), 'chapter-nj', 'm-maya', false)).ok).toBe(false);
    expect((await setChapterAccess(admin(), 'chapter-nj', 'm-maya', false)).ok).toBe(true);
    expect((await getChapter(maya(), 'newjersey'))?.takesPart).toBe(false);
    expect((await setChapterAccess(sam(), 'chapter-chi', 'm-maya', null)).ok).toBe(true);
    expect((await getChapter(maya(), 'chicago'))?.takesPart).toBe(false);
    expect(adminStore.audit().map((a) => a.summary)).toEqual(expect.arrayContaining([
      'Invited Maya Okafor to the Chicago chapter', 'Took back Maya Okafor\'s invite to the Chicago chapter', 'Kept Maya Okafor out of the New Jersey chapter',
    ]));
  });

  it('lets only the Super Admin change the places a chapter covers', async () => {
    resetDemoChapters();
    on();
    expect((await addChapterArea(maya(), 'chapter-chi', { countryCode: 'US', region: 'New Jersey', city: '' })).ok).toBe(false);
    const added = await addChapterArea(admin(), 'chapter-chi', { countryCode: 'us', region: 'New Jersey', city: '' });
    expect(added.ok).toBe(true);
    expect((await addChapterArea(admin(), 'chapter-chi', { countryCode: 'US', region: 'new jersey', city: '' })).ok).toBe(false);
    expect((await addChapterArea(admin(), 'chapter-chi', { countryCode: 'US', region: '', city: 'Gary' })).ok).toBe(false);
    openDemoChapters();
    expect((await getChapter(maya(), 'chicago'))?.takesPart).toBe(true);
    if (added.ok) expect((await removeChapterArea(admin(), 'chapter-chi', added.value.id)).ok).toBe(true);
    expect((await getChapter(maya(), 'chicago'))?.takesPart).toBe(false);
    expect(adminStore.audit().map((a) => a.summary)).toEqual(expect.arrayContaining(["Added New Jersey, US to the Chicago chapter's area"]));
  });

  it('lets only the Super Admin add, order, archive and restore chapters; a new one starts with no pages on', async () => {
    resetDemoChapters();
    on();
    for (const v of [maya(), sam()]) {
      expect((await saveChapter(v, null, draft)).ok).toBe(false);
      expect((await moveChapter(v, 'chapter-chi', 'up')).ok).toBe(false);
      expect((await removeChapter(v, 'chapter-chi')).ok).toBe(false);
    }
    const added = await saveChapter(admin(), null, draft);
    expect(added.ok).toBe(true);
    if (added.ok) expect(added.value.modules).toEqual({});
    expect((await saveChapter(admin(), null, { ...draft, name: 'Boston two' })).ok).toBe(false);
    expect((await moveChapter(admin(), 'chapter-chi', 'up')).ok).toBe(true);
    expect((await listChapters(admin())).map((c) => c.slug).slice(0, 3)).toEqual([SLUGS[0], 'chicago', 'newjersey']);
    expect((await listChapters(admin())).at(-1)?.slug).toBe('boston');
    if (!added.ok) throw new Error('Boston chapter was not created');
    const id = added.value.id;
    expect((await saveChapter(admin(), id, { ...draft, isOpen: true })).ok).toBe(true);
    expect((await getChapter(maya(), 'boston'))?.id).toBe(id);
    expect((await removeChapter(admin(), id)).ok).toBe(true);
    expect(await getChapter(admin(), 'boston')).toMatchObject({ id, isOpen: false, archivedAt: expect.any(String) });
    expect(await getChapter(maya(), 'boston')).toBeNull();
    expect((await setChapterArchived(maya(), id, false)).ok).toBe(false);
    expect((await setChapterArchived(admin(), id, false)).ok).toBe(true);
    expect(await getChapter(maya(), 'boston')).toMatchObject({ id, isOpen: true, archivedAt: null });
    expect(adminStore.audit().map((a) => a.summary)).toEqual(expect.arrayContaining(['Added the Boston chapter', 'Archived the Boston chapter', 'Restored the Boston chapter']));
  });

  it('lets only the Super Admin switch a chapter’s pages, and logs it', async () => {
    resetDemoChapters();
    on();
    const testville = await addTestville();
    expect((await setChapterModule(maya(), testville.id, 'jobs', false)).ok).toBe(false);
    expect((await setChapterModule(admin(), testville.id, 'jobs', false)).ok).toBe(true);
    expect((await getChapter(admin(), TESTVILLE_SLUG))?.modules.jobs).toBe(false);
    expect((await getChapter(admin(), 'newjersey'))?.modules.jobs).toBe(true);
    expect(adminStore.audit().at(-1)?.summary).toBe(`Turned jobs off for the ${testville.name} chapter`);
  });

  it('gives a coordinator their closed chapter’s page and its Space’s moderation, and takes back only what it gave', async () => {
    resetDemoChapters();
    on();
    const space = spaceStore.byId('space-writers')!;
    const testville = await addTestville();
    expect((await saveChapter(admin(), testville.id, { ...draftOf(testville), spaceId: space.id })).ok).toBe(true);
    expect((await addCoordinator(maya(), testville.id, 'm-maya')).ok).toBe(false);
    expect((await addCoordinator(admin(), testville.id, 'm-maya')).ok).toBe(true);
    expect(spaceStore.byId(space.id)!.moderatorIds).toContain('m-maya');
    // A closed chapter shows to its coordinator, and to nobody else.
    expect((await listChapters(maya())).map((c) => c.slug)).toEqual([TESTVILLE_SLUG]);
    expect(await listChapters(sam())).toEqual([]);
    // The coordinator edits the description, not the name, the settings, or another chapter.
    const mine = { ...draftOf(testville), spaceId: space.id };
    expect((await saveChapter(maya(), testville.id, { ...mine, description: 'Testville and beyond.' })).ok).toBe(true);
    expect((await saveChapter(maya(), testville.id, { ...mine, name: 'Testville!' })).ok).toBe(false);
    expect((await saveChapter(maya(), testville.id, { ...mine, isOpen: true })).ok).toBe(false);
    expect((await saveChapter(maya(), testville.id, { ...mine, guestPreview: true })).ok).toBe(false);
    expect((await saveChapter(maya(), testville.id, { ...mine, timeZone: 'Europe/London' })).ok).toBe(false);
    const nj = (await listChapters(admin()))[1]!;
    expect((await saveChapter(maya(), nj.id, { ...draftOf(nj), description: 'Not mine' })).ok).toBe(false);
    expect((await removeCoordinator(admin(), testville.id, 'm-maya')).ok).toBe(true);
    expect(spaceStore.byId(space.id)!.moderatorIds ?? []).not.toContain('m-maya');
  });
});
