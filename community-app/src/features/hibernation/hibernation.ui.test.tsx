/** Account hibernation (switch account_hibernation) in the preview: the Super Admin's panel and the warning notification's words. */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { demoHibernate, demoHibernationAudit, getHibernationBoard, resetDemoHibernation, setExempt } from '@/core/hibernation';
import { i18next, loadLanguage } from '@/core/i18n';
import { useLayoutStore } from '@/core/layout';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
const MAYA = 'm-maya';
const joseph = () => buildViewer('m-joseph');
const maya = () => buildViewer(MAYA);

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

beforeEach(() => {
  adminStore.replaceModules({});
  resetDemoHibernation();
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
});

describe('Admin, Hibernation', () => {
  it('off: no Hibernation tab', { timeout: 20000 }, async () => {
    renderAt('/admin', 'admin');
    await screen.findByRole('button', { name: 'Modules' }, W);
    expect(screen.queryByRole('button', { name: 'Hibernation' })).not.toBeInTheDocument();
  });

  it('on: counts; waking and exempting are the Super Admin’s, need a reason to exempt, and are audited', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ account_hibernation: true });
    demoHibernate(MAYA);
    expect((await setExempt(maya(), MAYA, true, 'mine')).ok).toBe(false);
    expect((await setExempt(joseph(), MAYA, true, '  ')).ok).toBe(false);
    const user = userEvent.setup();
    renderAt('/admin', 'admin');
    await user.click(await screen.findByRole('button', { name: 'Hibernation' }, W));
    const counts = await screen.findByLabelText('Hibernation counts', undefined, W);
    expect(within(counts).getByText('Hibernated').nextSibling?.textContent).toBe('1');
    const section = screen.getByRole('region', { name: 'Hibernated' });
    expect(within(section).getByText('Maya Okafor')).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Wake Maya Okafor' }));
    await waitFor(() => expect(demoHibernationAudit().map((a) => a.action)).toContain('hibernation_wake'));
    expect((await getHibernationBoard(joseph()))!.counts.hibernated).toBe(0);
    demoHibernate(MAYA, 'warned');
    expect((await setExempt(joseph(), MAYA, true, 'On a long shoot')).ok).toBe(true);
    expect(demoHibernationAudit().map((a) => a.action)).toContain('hibernation_exempt');
    expect((await getHibernationBoard(joseph()))!.counts).toEqual({ hibernated: 0, warned: 0, exempt: 1 });
  });
});

describe('the warning notification', () => {
  it('says how many days are left, in every language', async () => {
    for (const lng of ['en', 'es', 'fr', 'pt']) {
      await loadLanguage(lng);
      const text = i18next.getFixedT(lng, 'notifications')('Text.hibernationWarning', { count: 7 });
      expect(text).toContain('7');
      expect(text).not.toContain('Text.');
    }
  });
});
