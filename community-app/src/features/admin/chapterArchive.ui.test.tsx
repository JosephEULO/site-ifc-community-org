/**
 * Admin > Chapters, Archive and Restore (switch chapter_archive_ui, off to start). Off: the Remove control as before.
 * On: Archive with a confirm, the chapter marked Archived with Restore, and Restore bringing it back. Made-up chapter only
 * (Testville); the data service's archive and restore routes are tested in cloudflare/data/test.
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { GROUP_OF_MODULE } from '@/core/modules/groups';
import { addTestville, TESTVILLE_NAME } from '@/test/chapterFixtures';

const W = { timeout: 8000 };
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}
afterEach(() => cleanup());

describe('Admin, Chapters: Archive and Restore', () => {
  it('starts off, beside the other chapter switches', () => {
    expect(MODULES_OFF_BY_DEFAULT.has('chapter_archive_ui')).toBe(true);
    expect(GROUP_OF_MODULE.get('chapter_archive_ui')).toBe(GROUP_OF_MODULE.get('chapter_rooms'));
  });

  it('while off, shows Remove as before and no Archive or Restore', { timeout: 20000 }, async () => {
    await addTestville();
    adminStore.replaceModules({ chapters: true, chapter_archive_ui: false });
    useSession.setState({ accountId: 'admin' });
    renderAt('/admin?tab=chapters');
    const panel = await screen.findByRole('region', { name: 'Chapters' }, W);
    expect(await within(panel).findByRole('button', { name: `Remove the ${TESTVILLE_NAME} chapter` }, W)).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: `Archive the ${TESTVILLE_NAME} chapter` })).toBeNull();
  });

  it('while on, archives with a confirm, marks it Archived, and Restore brings it back', { timeout: 30000 }, async () => {
    await addTestville();
    adminStore.replaceModules({ chapters: true, chapter_archive_ui: true });
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=chapters');
    const panel = await screen.findByRole('region', { name: 'Chapters' }, W);
    expect(within(panel).queryByRole('button', { name: `Remove the ${TESTVILLE_NAME} chapter` })).toBeNull();
    await user.click(await within(panel).findByRole('button', { name: `Archive the ${TESTVILLE_NAME} chapter` }, W));
    const confirm = within(panel).getByRole('group', { name: `Archive the ${TESTVILLE_NAME} chapter` });
    expect(confirm).toHaveTextContent('records and linked Space will be kept');
    await user.click(within(confirm).getByRole('button', { name: 'Archive' }));
    const restore = await within(panel).findByRole('button', { name: `Restore the ${TESTVILLE_NAME} chapter` }, W);
    expect(within(panel).getAllByText('Archived').length).toBeGreaterThan(0);
    expect(adminStore.audit().map((a) => a.summary)).toContain(`Archived the ${TESTVILLE_NAME} chapter`);
    await user.click(restore);
    await waitFor(() => expect(within(panel).queryByRole('button', { name: `Restore the ${TESTVILLE_NAME} chapter` })).toBeNull(), W);
    expect(within(panel).getByRole('button', { name: `Archive the ${TESTVILLE_NAME} chapter` })).toBeInTheDocument();
    expect(adminStore.audit().map((a) => a.summary)).toContain(`Restored the ${TESTVILLE_NAME} chapter`);
  });
});
