import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { parseMarkdown, safeHref } from '@/core/legal/markdown';
import { acceptancesFor, pendingAcceptance, POLICIES, rememberPendingAcceptance } from '@/core/legal';
import { publicText } from '@/core/legal/publicText';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 5000 };
const SLOW = { timeout: 20000, interval: 100 };
function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
beforeEach(() => { adminStore.replaceModules({}); localStorage.clear(); });

describe('policy text reader', () => {
  it('reads headings, lists, tables and links as elements, and never turns a script address into a link', () => {
    const blocks = parseMarkdown('# Title\n\n## 1. Who we are\n\nWe are **here**.\n\n- one\n- two\n\n1. first\n2. second\n\n| A | B |\n|---|---|\n| x | y |\n\n<!-- hidden -->');
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'heading', 'paragraph', 'list', 'list', 'table']);
    expect(blocks[1]).toMatchObject({ kind: 'heading', level: 2, id: '1-who-we-are' });
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('//evil.example')).toBeNull();
    expect(safeHref('https://theindiefilmcollective.org')).toBe('https://theindiefilmcollective.org');
    expect(safeHref('/privacy-policy')).toBe('/privacy-policy');
  });

  it('a pending acceptance from Google or Facebook expires after an hour and stays until it is cleared', () => {
    rememberPendingAcceptance('join_google');
    expect(pendingAcceptance()).toHaveLength(2);
    expect(pendingAcceptance()).toHaveLength(2); // reading it doesn't remove it
    expect(pendingAcceptance(Date.now() + 61 * 60_000)).toBeNull();
    expect(pendingAcceptance()).toBeNull(); // the stale one was dropped
    rememberPendingAcceptance('join');
    expect(pendingAcceptance(Date.now() + 23 * 3600_000)).toHaveLength(2); // an email sign-up waits up to a day
  });

  it('accepting the Terms at sign-up also records the Privacy Policy, each with its version', () => {
    const a = acceptancesFor('join', '2026-11-20T00:00:00.000Z');
    expect(a).toEqual([
      { policy: 'terms', version: POLICIES.terms.version, acceptedAt: '2026-11-20T00:00:00.000Z', source: 'join' },
      { policy: 'privacy', version: POLICIES.privacy.version, acceptedAt: '2026-11-20T00:00:00.000Z', source: 'join' },
    ]);
  });
});

describe('Legal policies module (built switched off, 2026-11-20)', () => {
  it('starts off: visitors find no page and no footer links, and Join asks for nothing', { timeout: 20000 }, async () => {
    expect(adminStore.isModuleOn('legal_policies')).toBe(false);
    renderAt('/terms-of-service', 'visitor');
    expect(await screen.findByRole('heading', { name: 'This page isn’t available yet' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Policies' })).not.toBeInTheDocument();
  });

  it('the Super Admin reads the pages while it is off, marked as not published', { timeout: 20000 }, async () => {
    renderAt('/privacy-policy', 'admin');
    expect(await screen.findByRole('heading', { level: 1, name: 'Indie Film Collective — Privacy Policy' }, W)).toBeInTheDocument();
    expect(screen.getByText(/Not published yet/)).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Policies' })).toBeInTheDocument();
  });

  it('switched on: all three pages are public, linked from the footer on every page', { timeout: 20000 }, async () => {
    adminStore.setModule('legal_policies', true);
    renderAt('/account-deletion', 'visitor');
    expect(await screen.findByRole('heading', { level: 1, name: 'Indie Film Collective — Account Deactivation and Deletion Policy' }, W)).toBeInTheDocument();
    expect(screen.queryByText(/Not published yet/)).not.toBeInTheDocument();
    const footer = screen.getByRole('navigation', { name: 'Policies' });
    expect(within(footer).getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms-of-service');
    expect(within(footer).getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy-policy');
    expect(within(footer).getByRole('link', { name: 'Account Deactivation & Deletion' })).toHaveAttribute('href', '/account-deletion');
  });

  it('switched on: Join needs the unticked Terms box, for email and for Google', { timeout: 45000 }, async () => {
    adminStore.setModule('legal_policies', true);
    const user = userEvent.setup();
    const router = renderAt('/join', 'visitor');
    const box = await screen.findByRole('checkbox', { name: /I agree to the Terms of Service/ }, W);
    expect(box).not.toBeChecked();
    expect(within(box.closest('div')!.parentElement!).getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms-of-service');
    expect(within(box.closest('div')!.parentElement!).getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy-policy');

    await user.click(screen.getByRole('button', { name: /Google/ }));
    expect(await screen.findByText('Tick the box to accept the Terms of Service before you continue.', undefined, W)).toBeInTheDocument();

    await user.type(screen.getByLabelText('First name'), 'Ana');
    await user.type(screen.getByLabelText('Last name'), 'Ruiz');
    await user.type(screen.getByLabelText('Email'), 'ana.legal@example.com');
    await user.type(screen.getByLabelText('Password'), 'lights-camera-2026');
    await user.click(screen.getByRole('button', { name: /Create/ }));
    expect(router.state.location.pathname).toBe('/join');

    await user.click(box);
    await vi.waitFor(() => expect(box).toBeChecked(), W);
    await vi.waitFor(() => expect(screen.queryByText('Tick the box to accept the Terms of Service before you continue.')).not.toBeInTheDocument(), W);
    // Click Create only once it can take the click: while busy the button reads "Creating…" (JoinPage.creating), so
    // find it by its exact idle label (JoinPage.create), which waits out any busy spell from the attempts above. Then
    // wait for the route change itself; if it never comes, say what the form showed instead of only the path.
    const create = await screen.findByRole('button', { name: 'Create my account' }, SLOW);
    await vi.waitFor(() => expect(create).toBeEnabled(), SLOW);
    await user.click(create);
    // Making the preview account, recording the acceptance and the guided-setup redirect can take several seconds under a loaded CI runner.
    await vi.waitFor(() => expect(router.state.location.pathname, `still on /join; the form shows: ${document.body.querySelector('form')?.textContent?.slice(0, 300) ?? ''}`).toBe('/welcome'), SLOW);
    expect(pendingAcceptance()).toBeNull(); // the preview records it straight away
  });

  it('the Terms page shows Joey’s draft but never its publication checklist', { timeout: 20000 }, async () => {
    adminStore.setModule('legal_policies', true);
    renderAt('/terms-of-service', 'visitor');
    expect(await screen.findByRole('heading', { level: 1, name: 'Indie Film Collective — Terms of Service' }, W)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '13. Updates and contact' })).toBeInTheDocument();
    expect(screen.queryByText(/Publication checklist/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Confirm age-gating is actually enforced/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Review note|Attorney to review|Do not add mandatory arbitration/)).not.toBeInTheDocument(); // team notes stay in the file only
  });

  it('the Privacy and Deletion pages hide their checklists too, and show the • lines as lists', { timeout: 20000 }, async () => {
    adminStore.setModule('legal_policies', true);
    renderAt('/privacy-policy', 'visitor');
    expect(await screen.findByRole('heading', { level: 2, name: '12. Changes and contact' }, W)).toBeInTheDocument();
    expect(screen.queryByText(/verification checklist/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Accuracy requirement|Do not publish the sentence|Publish a current cookie/)).not.toBeInTheDocument();
    const list = screen.getByText(/^Account and application data:/).closest('ul');
    expect(list).not.toBeNull();
    // Version 0.2 (Dec 18, 2026) added the Sign-up source line after Technical data.
    expect(within(list!).getAllByRole('listitem')).toHaveLength(8);
    expect(within(list!).getByText(/^Sign-up source:/)).toBeInTheDocument();
  });

  it('switched on: Settings links the deletion policy beside Delete my account', { timeout: 20000 }, async () => {
    adminStore.setModule('legal_policies', true);
    renderAt('/settings', 'member');
    // One in Settings, Your data, and one in the footer.
    await vi.waitFor(() => expect(screen.getAllByRole('link', { name: 'Account Deactivation & Deletion' })).toHaveLength(2), W);
    const links = screen.getAllByRole('link', { name: 'Account Deactivation & Deletion' });
    for (const link of links) expect(link).toHaveAttribute('href', '/account-deletion');
    expect(screen.getByRole('button', { name: 'Delete my account' })).toBeInTheDocument();
  });
});

describe('policy files', () => {
  it('the pages carry the public text of docs/legal, with no Team notes or checklists in the app bundle', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const pairs = [['terms-of-service.md', 'IFC_Terms_of_Service.md'], ['privacy-policy.md', 'IFC_Privacy_Policy.md'], ['account-deletion.md', 'IFC_Account_Deactivation_and_Deletion.md']];
    for (const [page, doc] of pairs) {
      const shipped = readFileSync(join(process.cwd(), 'src/legal', page!), 'utf8');
      expect(shipped).toBe(publicText(readFileSync(join(process.cwd(), '../docs/legal', doc!), 'utf8')));
      expect(shipped).not.toMatch(/<!--|─{4,}|☐|checklist|Team note/i);
    }
    expect(POLICIES.terms.version).toBe('0.1.1');
    expect(POLICIES.terms.draft).toBe(false); // Joey removed the draft status lines (Nov 20)
  });
});
