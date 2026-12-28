/**
 * A chapter's own picture (its avatar, migration 0040) and its description and cover in the preview, with the data
 * service's rule (cloudflare/data/test/chapter-sites.test.mjs): the Super Admin always, member or not; its coordinators
 * while chapters is on; nobody else. Made-up chapter only (Testville).
 */
import { describe, expect, it } from 'vitest';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { addCoordinator, draftOf, getChapter, saveChapter, setChapterCover, setChapterPicture } from './index';
import { addTestville, TESTVILLE_SLUG } from '@/test/chapterFixtures';

const admin = () => buildViewer('m-joseph');
const pic = { src: 'https://example.test/testville.webp', focusX: 40, focusY: 60, zoom: 1.2 };

describe('chapter picture, cover and description', () => {
  it('the Super Admin edits all three without joining', async () => {
    const c = await addTestville();
    adminStore.replaceModules({ chapters: true });
    expect((await getChapter(admin(), TESTVILLE_SLUG))!.joined).toBe(false);
    expect((await saveChapter(admin(), c.id, { ...draftOf(c), description: 'Shoots every month.' })).ok).toBe(true);
    expect((await setChapterCover(admin(), c.id, pic)).ok).toBe(true);
    const r = await setChapterPicture(admin(), c.id, pic);
    expect(r.ok && r.value.picture).toMatchObject({ src: pic.src, focusX: 40, focusY: 60, zoom: 1.2 });
    expect((await getChapter(admin(), TESTVILLE_SLUG))!.description).toBe('Shoots every month.');
    expect((await setChapterPicture(admin(), c.id, null)).ok).toBe(true);
    expect((await getChapter(admin(), TESTVILLE_SLUG))!.picture).toBeNull();
  });

  it('a coordinator while chapters is on; a plain member never', async () => {
    const c = await addTestville();
    adminStore.replaceModules({ chapters: true });
    await addCoordinator(admin(), c.id, 'm-dev');
    expect((await setChapterPicture(buildViewer('m-dev'), c.id, pic)).ok).toBe(true);
    expect(await setChapterPicture(buildViewer('m-maya'), c.id, pic)).toMatchObject({ ok: false });
    adminStore.replaceModules({ chapters: false });
    expect(await setChapterPicture(buildViewer('m-dev'), c.id, pic)).toMatchObject({ ok: false });
    expect((await setChapterPicture(admin(), c.id, pic)).ok).toBe(true);
  });
});
