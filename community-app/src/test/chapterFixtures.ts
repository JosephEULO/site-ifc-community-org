/**
 * Test-only chapter fixtures. Tests never use a real chapter as their working fixture: they add Testville, a made-up
 * chapter in a made-up place, through the same calls the Super Admin uses. The ten chapters the app ships with are
 * read from the data Worker's migration (0029), so the tests can check that the preview starts with the same ten in the
 * same order without naming any of them here.
 */
import seedSql from '../../cloudflare/data/migrations/0029_chapters.sql?raw';
import { buildViewer } from '@/core/api/mockApi';
import { addChapterArea, CHAPTER_MODULE_IDS, listChapters, saveChapter, setChapterModule, type Chapter, type ChapterDraft } from '@/core/chapters';

/** The ten chapters migration 0029 seeds, in position order: slug and name. */
export const SEEDED_CHAPTERS: { slug: string; name: string }[] = (() => {
  const start = seedSql.indexOf('insert or ignore into chapters (');
  const block = seedSql.slice(start, seedSql.indexOf(';', start));
  return [...block.matchAll(/\(\s*'[0-9a-f-]{36}',\s*'([a-z0-9-]+)',\s*'([^']+)'/g)].map((m) => ({ slug: m[1]!, name: m[2]! }));
})();

export const TESTVILLE_SLUG = 'testville';
export const TESTVILLE_NAME = 'Testville Test Chapter';
/** The made-up place Testville covers, and a member's place inside it. */
export const TESTVILLE_AREA = { countryCode: 'US', region: 'Test State', city: 'Testville' };
export const TESTVILLE_DRAFT: ChapterDraft = {
  slug: TESTVILLE_SLUG, name: TESTVILLE_NAME, area: 'Testville, TS', description: 'A made-up chapter for tests: meetups, shoots and screenings in Testville.',
  spaceId: null, timeZone: 'America/Chicago', language: 'en', isOpen: false, guestPreview: false,
};

/**
 * Adds Testville the way the Super Admin would, set up like the ten the app ships with: closed, every community page on,
 * and one place in its area. Safe to call twice. Returns the chapter as the Super Admin sees it.
 */
export async function addTestville(): Promise<Chapter> {
  const admin = buildViewer('m-joseph');
  const there = (await listChapters(admin)).find((c) => c.slug === TESTVILLE_SLUG);
  if (there) return there;
  const added = await saveChapter(admin, null, TESTVILLE_DRAFT);
  if (!added.ok) throw new Error(`Testville wasn’t added: ${added.errors.join(' ')}`);
  for (const id of CHAPTER_MODULE_IDS) await setChapterModule(admin, added.value.id, id, true);
  await addChapterArea(admin, added.value.id, TESTVILLE_AREA);
  return (await listChapters(admin)).find((c) => c.slug === TESTVILLE_SLUG)!;
}
