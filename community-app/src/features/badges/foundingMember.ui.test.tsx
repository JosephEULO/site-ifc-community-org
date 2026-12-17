/** The Founding Member badge (switch founding_member_badge) in the preview: off hides it everywhere; on it shows on the profile and member cards for members who joined before 2027; the Super Admin grants and revokes it by hand, and each change is audited. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { store } from '@/core/api/store';
import { demoFoundingAudit, resetDemoFoundingMembers, setFoundingMember } from '@/core/foundingMember';
import { useLayoutStore } from '@/core/layout';
import type { Member } from '@/core/types';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const W = { timeout: 8000 };
function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
}
const list = () => screen.findByRole('region', { name: /All members/ }, W);

let mayaBefore: Member;
beforeEach(() => {
  adminStore.replaceModules({});
  resetDemoFoundingMembers();
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
  mayaBefore = store.byId('m-maya')!;
});
afterEach(() => { store.upsert(mayaBefore); });

describe('Founding Member badge', () => {
  it('starts off: no badge on a founder’s profile or on any member card', { timeout: 20000 }, async () => {
    expect(adminStore.isModuleOn('founding_member_badge')).toBe(false);
    renderAt('/members/maya-okafor', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: /Maya Okafor/ }, W)).toBeInTheDocument();
    expect(screen.queryByText('Founding Member')).not.toBeInTheDocument();
    expect(screen.queryByTestId('founding-member-badge')).not.toBeInTheDocument();
  });

  it('off: no badge on the member cards either', { timeout: 20000 }, async () => {
    renderAt('/members', 'member');
    const region = await list();
    await within(region).findAllByRole('button', { name: /^Connect with / }, W);
    expect(within(region).queryAllByTestId('founding-member-badge')).toHaveLength(0);
  });

  it('on: a member who joined before 2027 shows the gold badge on the profile and on member cards', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ founding_member_badge: true });
    renderAt('/members/maya-okafor', 'member');
    const badges = await screen.findAllByTestId('founding-member-badge', {}, W);
    expect(badges.length).toBeGreaterThan(0);
    expect(badges.some((b) => b.textContent?.includes('Founding Member'))).toBe(true);
    expect(badges.some((b) => b.getAttribute('style')?.includes('rgb(252, 192, 26)') || b.innerHTML.includes('#fcc01a'))).toBe(true);
  });

  it('on: member cards mark founders', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ founding_member_badge: true });
    renderAt('/members', 'member');
    const region = await list();
    await within(region).findAllByRole('button', { name: /^Connect with / }, W);
    expect((await within(region).findAllByTestId('founding-member-badge', {}, W)).length).toBeGreaterThan(0);
  });

  it('on: a member who joined in 2027 has no badge', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ founding_member_badge: true });
    store.upsert({ ...mayaBefore, joinedYear: 2027 });
    renderAt('/members/maya-okafor', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: /Maya Okafor/ }, W)).toBeInTheDocument();
    expect(screen.queryByTestId('founding-member-badge')).not.toBeInTheDocument();
  });

  it('the Super Admin grants it by hand from the Staff menu, and the grant is audited', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ founding_member_badge: true });
    store.upsert({ ...mayaBefore, joinedYear: 2027 });
    const user = userEvent.setup();
    renderAt('/members', 'admin');
    const region = await list();
    const grant = await within(region).findByRole('button', { name: 'Make Founding Member: Maya Okafor' }, W);
    await user.click(grant);
    expect(await within(region).findByRole('button', { name: 'Remove Founding Member: Maya Okafor' }, W)).toBeInTheDocument();
    expect(demoFoundingAudit()).toEqual([expect.objectContaining({ actorId: 'm-joseph', memberId: 'm-maya', action: 'founding_member_grant', before: 'auto', after: 'granted' })]);
  });

  it('the Super Admin revokes it by hand from the Staff menu, and the revoke is audited', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ founding_member_badge: true });
    const user = userEvent.setup();
    renderAt('/members', 'admin');
    const region = await list();
    await user.click(await within(region).findByRole('button', { name: 'Remove Founding Member: Maya Okafor' }, W));
    expect(await within(region).findByRole('button', { name: 'Make Founding Member: Maya Okafor' }, W)).toBeInTheDocument();
    expect(demoFoundingAudit()).toEqual([expect.objectContaining({ actorId: 'm-joseph', memberId: 'm-maya', action: 'founding_member_revoke', before: 'auto', after: 'revoked' })]);
  });

  it('members and moderators see no grant or revoke control, and the preview refuses them', { timeout: 30000 }, async () => {
    adminStore.replaceModules({ founding_member_badge: true });
    renderAt('/members', 'moderator');
    const region = await list();
    await within(region).findAllByRole('button', { name: /^Connect with / }, W);
    expect(within(region).queryByRole('button', { name: /Founding Member:/ })).not.toBeInTheDocument();
    const r = await setFoundingMember(buildViewer('m-maya'), 'm-theo', 'granted');
    expect(r.ok).toBe(false);
    expect(demoFoundingAudit()).toHaveLength(0);
  });
});
