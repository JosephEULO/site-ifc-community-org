/**
 * Admin > Chapters, "Rooms for chapters" (owner, Dec 13: the backfill in one click, nobody runs SQL): the dry run first,
 * listing each Room with its moderator and member counts, then a confirm that makes them. The data service's routes are
 * tested in cloudflare/data/test/chapter-rooms.test.mjs; here the make step is stood in for, as the preview can't make Rooms.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { addTestville, TESTVILLE_NAME } from '@/test/chapterFixtures';

const made = vi.hoisted(() => vi.fn(async () => ({ ok: true as const, value: { created: 11 } })));
vi.mock('@/core/chapters', async (original) => ({ ...(await original<typeof import('@/core/chapters')>()), createChapterRooms: made }));

const W = { timeout: 8000 };
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}
afterEach(() => { cleanup(); made.mockClear(); });

describe('Admin, Chapters: Rooms for chapters', () => {
  it('shows the dry run first, then makes the Rooms on a confirm', { timeout: 20000 }, async () => {
    await addTestville();
    adminStore.replaceModules({ chapters: true });
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=chapters');
    const section = await screen.findByRole('region', { name: 'Rooms for chapters' }, W);
    await user.click(within(section).getByRole('button', { name: 'Check chapters without a Room' }));
    const list = await within(section).findByRole('list', { name: 'Rooms to create' }, W);
    expect(list).toHaveTextContent(`${TESTVILLE_NAME}: 0 moderators, 0 members`);
    expect(made).not.toHaveBeenCalled();
    const n = within(list).getAllByRole('listitem').length;
    await user.click(within(section).getByRole('button', { name: `Create ${n} Rooms` }));
    expect(made).toHaveBeenCalledTimes(1);
    expect(await within(section).findByRole('status', undefined, W)).toHaveTextContent('Created 11 Rooms.');
  });

  it('isn’t there while Chapter Rooms is off', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ chapters: true, chapter_rooms: false });
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin?tab=chapters');
    await screen.findByRole('region', { name: 'Chapters' }, W);
    expect(screen.queryByRole('region', { name: 'Rooms for chapters' })).not.toBeInTheDocument();
  });
});
