/**
 * Chapter auto-join (switch chapter_auto_join, off to start): the member's notice on the Chapters page ("You’ve joined X.
 * Switch or leave anytime.") with one-click switch and leave, the suggestion card, and the notification's words. The
 * placing itself is the data service's (cloudflare/data/test/chapter-auto-join.test.mjs); the preview stands in with
 * placeDemoMember. Made-up chapters only.
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { addChapterArea, getChapterPlacement, listChapters, placeDemoMember, saveChapter, type Chapter } from '@/core/chapters';
import { placeForChapters } from '@/core/location/mockLocation';
import { notificationText } from '@/features/notifications/NotificationsPage';
import { TESTVILLE_DRAFT } from '@/test/chapterFixtures';

const W = { timeout: 8000 };
const admin = () => buildViewer('m-joseph');
const maya = () => buildViewer('m-maya');
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}
/** Two open made-up chapters that both cover Maya's place, and one closed one. */
async function setUp(extra: Record<string, boolean> = {}) {
  adminStore.replaceModules({ chapters: true, chapter_auto_join: true, ...extra });
  const place = placeForChapters('m-maya')!;
  const made = async (slug: string, name: string, open: boolean): Promise<Chapter> => {
    const r = await saveChapter(admin(), null, { ...TESTVILLE_DRAFT, slug, name, isOpen: open });
    if (!r.ok) throw new Error(r.errors.join(' '));
    await addChapterArea(admin(), r.value.id, { countryCode: place.countryCode, region: place.region, city: '' });
    return r.value;
  };
  return { city: await made('testcity', 'Testcity', true), region: await made('testregion', 'Testregion', true), closed: await made('testclosed', 'Testclosed', false) };
}
const joinedSlugs = async () => (await listChapters(maya())).filter((c) => c.joined).map((c) => c.slug).sort();

afterEach(() => cleanup());

describe('chapter auto-join: the notice', () => {
  it('says nothing while the switch is off', { timeout: 20000 }, async () => {
    const { city } = await setUp({ chapter_auto_join: false });
    placeDemoMember('m-maya', city.id, 'joined');
    expect(await getChapterPlacement(maya())).toEqual({ joined: null, switchTo: [], suggested: null });
    renderAt('/chapters');
    await screen.findByRole('heading', { name: 'Chapters', level: 1 }, W);
    expect(screen.queryByText(/You’ve joined/)).not.toBeInTheDocument();
  });

  it('tells the member where they were placed, and switches in one click', { timeout: 20000 }, async () => {
    const { city } = await setUp();
    placeDemoMember('m-maya', city.id, 'joined');
    const user = userEvent.setup();
    renderAt('/chapters');
    expect(await screen.findByText('You’ve joined Testcity. Switch or leave anytime.', { exact: false }, W)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Switch to Testregion' }));
    await waitFor(async () => expect(await joinedSlugs()).toEqual(['testregion']), W);
  });

  it('leaves in one click', { timeout: 20000 }, async () => {
    const { city } = await setUp();
    placeDemoMember('m-maya', city.id, 'joined');
    const user = userEvent.setup();
    renderAt('/chapters');
    await user.click(await screen.findByRole('button', { name: 'Leave Testcity' }, W));
    await waitFor(async () => expect(await joinedSlugs()).toEqual([]), W);
    await waitFor(() => expect(screen.queryByText(/You’ve joined/)).not.toBeInTheDocument(), W);
  });

  it('keeps a closed chapter as a suggestion until it opens', { timeout: 20000 }, async () => {
    const { closed } = await setUp();
    placeDemoMember('m-maya', closed.id, 'suggested');
    expect((await getChapterPlacement(maya())).suggested).toBeNull();
    const r = await saveChapter(admin(), closed.id, { ...TESTVILLE_DRAFT, slug: 'testclosed', name: 'Testclosed', isOpen: true });
    expect(r.ok).toBe(true);
    const user = userEvent.setup();
    renderAt('/chapters');
    expect(await screen.findByText('Suggested for you: Testclosed — ask to join', undefined, W)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Join Testclosed' }));
    await waitFor(async () => expect(await joinedSlugs()).toEqual(['testclosed']), W);
  });
});

describe('chapter auto-join: the notification', () => {
  it('reads “You’ve joined X. Switch or leave anytime.”', () => {
    expect(notificationText({ id: '1', kind: 'chapter_joined', createdAt: '', read: false, detail: 'Testcity', link: '/chapters' } as Parameters<typeof notificationText>[0]))
      .toBe('You’ve joined Testcity. Switch or leave anytime.');
  });
});
