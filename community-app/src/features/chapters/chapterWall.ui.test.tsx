/**
 * The chapter wall (switch chapter_wall, off to start): a chapter's page shows its Room's wall with the Room's own pieces.
 * Who may post, pin and preview is the data service's call (cloudflare/data/test/chapter-wall.test.mjs); here the
 * preview's rules decide, on Testville, a made-up chapter linked to the preview's Writers' Room.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { draftOf, listChapters, openDemoChapters, saveChapter } from '@/core/chapters';
import { TESTVILLE_NAME, TESTVILLE_SLUG, addTestville } from '@/test/chapterFixtures';

const W = { timeout: 8000 };
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}
const admin = () => buildViewer('m-joseph');
async function setUp(guestPreview: boolean) {
  await addTestville();
  openDemoChapters(guestPreview);
  const c = (await listChapters(admin())).find((x) => x.slug === TESTVILLE_SLUG)!;
  const saved = await saveChapter(admin(), c.id, { ...draftOf(c), spaceId: 'space-writers', guestPreview });
  expect(saved.ok).toBe(true);
}
afterEach(() => cleanup());

describe('chapter wall', () => {
  it('isn’t on the chapter page while the switch is off', { timeout: 20000 }, async () => {
    await setUp(false);
    adminStore.replaceModules({ chapters: true });
    useSession.setState({ accountId: 'admin' });
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    expect(await screen.findByRole('heading', { name: TESTVILLE_NAME }, W)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Chapter wall' })).not.toBeInTheDocument();
  });

  it('on: the Super Admin gets the Room’s own wall, with its composer and posts', { timeout: 20000 }, async () => {
    await setUp(false);
    adminStore.replaceModules({ chapters: true, chapter_wall: true });
    useSession.setState({ accountId: 'admin' });
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    const wall = (await screen.findByRole('heading', { name: 'Chapter wall' }, W)).closest<HTMLElement>('[data-chapter-wall]')!;
    expect(wall).toHaveAttribute('data-chapter-wall', 'full');
    expect(await within(wall).findByText(`Share with the ${TESTVILLE_NAME} chapter`, undefined, W)).toBeInTheDocument();
    expect((await within(wall).findAllByRole('article', undefined, W)).length).toBeGreaterThan(0);
    expect(within(wall).getByRole('link', { name: 'Open the Room' })).toHaveAttribute('href', '/spaces/writers-room');
    expect(within(wall).queryByText('A preview. Join the chapter to read the replies and take part.')).not.toBeInTheDocument();
  });

  it('on: a member who hasn’t joined gets a note to join, not the posts', { timeout: 20000 }, async () => {
    await setUp(false);
    adminStore.replaceModules({ chapters: true, chapter_wall: true });
    useSession.setState({ accountId: 'member' });
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    const wall = (await screen.findByRole('heading', { name: 'Chapter wall' }, W)).closest<HTMLElement>('[data-chapter-wall]')!;
    expect(wall).toHaveAttribute('data-chapter-wall', 'locked');
    expect(within(wall).getByText(`Members of the ${TESTVILLE_NAME} chapter post here. Join the chapter to see the wall and take part.`)).toBeInTheDocument();
    expect(within(wall).queryByRole('article')).not.toBeInTheDocument();
  });

  it('on, with guest preview: a read-only preview, with no reactions, replies or post menus', { timeout: 20000 }, async () => {
    await setUp(true);
    adminStore.replaceModules({ chapters: true, chapter_wall: true, guest_preview: true });
    useSession.setState({ accountId: 'member' });
    renderAt(`/chapters/${TESTVILLE_SLUG}`);
    const wall = (await screen.findByRole('heading', { name: 'Chapter wall' }, W)).closest<HTMLElement>('[data-chapter-wall]')!;
    expect(wall).toHaveAttribute('data-chapter-wall', 'preview');
    expect(within(wall).getByText(`A preview of the ${TESTVILLE_NAME} chapter wall. Join the chapter to read everything and take part.`)).toBeInTheDocument();
    const posts = await within(wall).findAllByRole('article', undefined, W);
    expect(posts.length).toBeGreaterThan(0);
    expect(posts.length).toBeLessThanOrEqual(5);
    for (const p of posts) {
      expect(within(p).getByText('A preview. Join the chapter to read the replies and take part.')).toBeInTheDocument();
      expect(within(p).queryByRole('button', { name: /applause|comment|options/i })).not.toBeInTheDocument();
    }
    expect(within(wall).queryByText(`Share with the ${TESTVILLE_NAME} chapter`)).not.toBeInTheDocument();
  });
});
