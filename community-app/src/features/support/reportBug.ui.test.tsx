import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { useLayoutStore } from '@/core/layout';
import { listBugReports } from '@/core/operations';
import { buildViewer } from '@/core/api/mockApi';
import { describeBrowser, deviceLine, safePagePath, stepsWithExpected, useLastPage } from './reportBug';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const W = { timeout: 4000 };

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

describe('what Report a Bug adds for the member', () => {
  it('keeps only the page path, never its ?query or #part, and hides private invite links', () => {
    expect(safePagePath('/members/maya?tab=films#top')).toBe('/members/maya');
    expect(safePagePath('/invite/abc123secret')).toBe('/invite/…');
    expect(safePagePath('/r/xyz')).toBe('/r/…');
    expect(safePagePath('')).toBe('/');
  });

  it('names the browser and device in a few words, with the screen and site version', () => {
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
    expect(describeBrowser(mac)).toBe('Chrome 131 on macOS');
    expect(describeBrowser(iphone)).toBe('Safari 18 on iPhone');
    expect(deviceLine(mac, 1440, 900, { env: 'staging', version: '0.1.0', commit: 'dff76aa' })).toBe('Chrome 131 on macOS · 1440×900 · site staging v0.1.0 dff76aa');
    expect(deviceLine('x'.repeat(500), 0, 0, { env: '', version: '', commit: '' }).length).toBeLessThanOrEqual(300);
  });

  it('saves what they expected with the report, or nothing if they left it blank', () => {
    expect(stepsWithExpected('  The page to load  ')).toBe('What I expected: The page to load');
    expect(stepsWithExpected('   ')).toBe('');
  });
});

describe('Report a Bug in the menu (Joey, 2026-11-28)', () => {
  beforeEach(() => {
    useLayoutStore.setState({ choice: 'studio', openGroups: {} });
    useLastPage.setState({ path: '' });
  });
  afterEach(() => adminStore.setModule('report_bug', false));

  it('starts off: members see no menu item', async () => {
    useSession.setState({ accountId: 'member' });
    renderAt('/');
    const menu = await screen.findByRole('navigation', { name: 'Main' }, W);
    expect(within(menu).queryByRole('link', { name: 'Report a Bug' })).not.toBeInTheDocument();
    expect(within(menu).getByRole('link', { name: 'Help & Support' })).toBeInTheDocument();
  });

  it('the Super Admin sees it while it is off, with a note that only they can', async () => {
    useSession.setState({ accountId: 'admin' });
    renderAt('/report-bug');
    expect(await screen.findByText(/Only you can see Report a Bug/, undefined, W)).toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Report a bug' })).toBeInTheDocument();
  });

  it('switched on, a member reports a bug from the page they were on, and the team gets it with the details', async () => {
    adminStore.setModule('report_bug', true);
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup();
    renderAt('/events');
    const menu = await screen.findByRole('navigation', { name: 'Main' }, W);
    await user.click(within(menu).getByRole('link', { name: 'Report a Bug' }));
    const form = await screen.findByRole('form', { name: 'Report a bug' }, W);
    expect(within(form).getByText(/\/events$/)).toBeInTheDocument();
    expect(within(form).queryByText(/Only you can see/)).not.toBeInTheDocument();
    const send = within(form).getByRole('button', { name: 'Send report' });
    expect(send).toBeDisabled();
    await user.type(within(form).getByLabelText('What went wrong?'), 'The RSVP button does nothing');
    await user.type(within(form).getByLabelText(/What did you expect/), 'To be on the list');
    await user.click(send);
    expect(await screen.findByText('Thank you. Your report is with the team.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to where you were' })).toHaveAttribute('href', '/events');

    const team = await listBugReports(buildViewer('m-sam'));
    const mine = team.find((b) => b.whatHappened === 'The RSVP button does nothing');
    expect(mine?.whereSeen).toMatch(/\/events$/);
    expect(mine?.steps).toBe('What I expected: To be on the list');
    expect(mine?.device).toMatch(/site /);
  });

  it('screenshots (switch bug_screenshots): off, no picker; on, up to 3 images with previews, and the team sees them with the report', async () => {
    adminStore.setModule('report_bug', true);
    useSession.setState({ accountId: 'member' });
    const user = userEvent.setup({ applyAccept: false });
    renderAt('/report-bug');
    let form = await screen.findByRole('form', { name: 'Report a bug' }, W);
    expect(within(form).queryByText('Screenshots (optional)')).not.toBeInTheDocument();
    adminStore.setModule('bug_screenshots', true);
    try {
      cleanup();
      renderAt('/report-bug');
      form = await screen.findByRole('form', { name: 'Report a bug' }, W);
      const png = (name: string, size = 2000) => new File([new Uint8Array(size)], name, { type: 'image/png' });
      const pick = () => within(form).getByLabelText('Add a screenshot');
      await user.upload(pick(), [png('one.png'), new File(['x'], 'notes.txt', { type: 'text/plain' }), png('big.png', 6 * 1024 * 1024)]);
      expect(within(form).getByText('notes.txt isn’t a PNG, JPG, WebP or GIF image.')).toBeInTheDocument();
      expect(within(form).getByText('big.png is over 5 MB. Try a smaller screenshot.')).toBeInTheDocument();
      expect(within(form).getAllByRole('img', { name: /^Screenshot \d$/ })).toHaveLength(1);
      await user.upload(pick(), [png('two.png'), png('three.png'), png('four.png')]);
      expect(within(form).getAllByRole('img', { name: /^Screenshot \d$/ })).toHaveLength(3);
      expect(within(form).getByText('Add up to 3 screenshots.')).toBeInTheDocument();
      expect(within(form).queryByLabelText('Add a screenshot')).toBeNull();
      await user.click(within(form).getByRole('button', { name: 'Remove screenshot 2' }));
      expect(within(form).getAllByRole('img', { name: /^Screenshot \d$/ })).toHaveLength(2);
      await user.type(within(form).getByLabelText('What went wrong?'), 'The menu covers the page');
      await user.click(within(form).getByRole('button', { name: 'Send report' }));
      expect(await screen.findByText('Thank you. Your report is with the team.', undefined, W)).toBeInTheDocument();
      const bug = (await listBugReports(buildViewer('m-sam'))).find((b) => b.whatHappened === 'The menu covers the page');
      expect(bug?.screenshots).toHaveLength(2);

      cleanup();
      useSession.setState({ accountId: 'moderator' });
      renderAt('/support');
      const shot = await screen.findAllByRole('link', { name: 'Open screenshot 1' }, W);
      expect(shot.length).toBeGreaterThan(0);
    } finally {
      adminStore.setModule('bug_screenshots', false);
    }
  });

  it('visitors who are not signed in are asked to sign in instead', async () => {
    adminStore.setModule('report_bug', true);
    useSession.setState({ accountId: 'visitor' });
    renderAt('/report-bug');
    await waitFor(() => expect(screen.getByText('Sign in to report a bug')).toBeInTheDocument(), W);
    expect(screen.queryByRole('form', { name: 'Report a bug' })).not.toBeInTheDocument();
  });
});
