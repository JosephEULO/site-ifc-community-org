/**
 * Profile banner v2 on a phone (iPhone.dc.html, owner-approved Dec 13, 2026) and the Super Admin's "member since" year
 * (migration 0042). The screen width is faked through matchMedia. Made-up demo people only; no real member data.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { useOnline } from '@/core/community/onlineStore';
import { useLayoutStore } from '@/core/layout';
import { resetDemoBanner, setMemberSince, sinceYear, validMemberSinceYear } from '@/core/profileBanner';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const realMatchMedia = window.matchMedia;
/** A screen this wide: max-width and min-width queries answer from it. */
function screenWidth(px: number) {
  window.matchMedia = ((query: string) => {
    const max = /max-width:\s*([\d.]+)px/.exec(query);
    const min = /min-width:\s*([\d.]+)px/.exec(query);
    const matches = max ? px <= Number(max[1]) : min ? px >= Number(min[1]) : false;
    return { matches, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false } as unknown as MediaQueryList;
  }) as typeof window.matchMedia;
}

function renderAt(path: string, accountId: string) {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const banner = () => screen.findByRole('region', { name: 'Maya Okafor’s profile banner' }, W);
async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  const b = await banner();
  await user.click(within(b).getByRole('button', { name: 'More' }));
  return screen.findByRole('menu', undefined, W);
}

beforeEach(() => {
  resetDemoBanner();
  // The Studio layout: the live default.
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
  adminStore.setModule('profile_banner_v2', true);
  adminStore.setModule('member_score', true);
  useOnline.setState({ ids: new Set(['m-maya']) });
});
afterEach(() => {
  window.matchMedia = realMatchMedia;
  adminStore.setModule('profile_banner_v2', false);
  adminStore.setModule('member_score', false);
  useOnline.setState({ ids: new Set() });
});

describe('profile banner v2 on a phone (390px)', () => {
  it('is compact: the green dot but no “Online now” line, the tabs in one scrolling row, no score, no Links card', { timeout: 20000 }, async () => {
    screenWidth(390);
    renderAt('/members/maya-okafor', 'member');
    const b = await banner();
    expect(b).toHaveAttribute('data-compact');
    // Online: the dot on the picture only.
    expect(within(b).getByRole('img', { name: 'Online now' })).toBeInTheDocument();
    expect(within(b).queryByText('Online now')).toBeNull();
    // Name, roles on one line, and place · year on one muted line.
    expect(within(b).getByRole('heading', { level: 1, name: /Maya Okafor/ })).toHaveClass('text-[30px]');
    expect(b.querySelector('[data-banner-roles]')).toHaveClass('truncate');
    expect(b.querySelector('[data-banner-meta]')!.textContent).toMatch(/^Member since \d{4}$/);
    // The link tiles: 32px, one row that scrolls sideways.
    const tiles = within(b).getByRole('list', { name: 'Links' });
    expect(tiles).toHaveClass('flex-nowrap', 'overflow-x-auto');
    expect(within(tiles).getByRole('button', { name: 'Member card' })).toHaveClass('size-8');
    // The tabs: one row (no wrapping), scrolling sideways on a phone.
    const tabs = screen.getByRole('tablist');
    expect(tabs).toHaveAttribute('data-scroll-on-phone');
    expect(tabs.className).toMatch(/max-sm:flex-nowrap/);
    expect(tabs.className).toMatch(/max-sm:overflow-x-auto/);
    for (const tab of within(tabs).getAllByRole('tab')) expect(tab.className).toMatch(/max-sm:whitespace-nowrap/);
    // The SparkScore is on Home, not here (owner, Dec 23, 2026).
    expect(screen.queryByRole('button', { name: /Your SparkScore/ })).toBeNull();
    // The Overview's Links card is hidden on a phone (the banner row shows the same links).
    const linksCard = document.querySelector('[data-links-card]');
    if (linksCard) expect(linksCard).toHaveClass('max-sm:hidden');
  });

  it('has the SparkScore on Home as one line above the feed that opens the full card', { timeout: 20000 }, async () => {
    screenWidth(390);
    renderAt('/', 'member');
    const score = await screen.findByRole('button', { name: /Your SparkScore/ }, { timeout: 12000 });
    expect(score).toHaveAttribute('data-score-compact');
    expect(score).toHaveAttribute('aria-expanded', 'false');
    await userEvent.setup().click(score);
    // One card, not a second one among the side cards.
    expect(await screen.findAllByRole('img', { name: /out of 100/ }, W)).toHaveLength(1);
  });

  it('staff links move into ⋯; the page keeps one small row of buttons beside the picture', { timeout: 20000 }, async () => {
    screenWidth(390);
    const user = userEvent.setup();
    renderAt('/members/maya-okafor', 'admin');
    const b = await banner();
    const actions = b.querySelector('[data-banner-actions]') as HTMLElement;
    expect(within(actions).queryByRole('link', { name: 'Edit' })).toBeNull();
    const menu = await openMenu(user);
    const items = within(menu).getAllByRole('menuitem').map((i) => i.textContent);
    expect(items).toEqual(expect.arrayContaining(['Share profile', 'Copy profile link', 'Member since year…']));
    // SA-001: the Super Admin also adjusts another member's banner and picture, after the staff links.
    expect(items).toEqual(['Edit profile', 'Banner and picture', 'Adjust banner', 'Adjust picture', 'Share profile', 'Copy profile link', 'Member since year…']);
  });
});

describe('profile banner v2 on a desktop (1280px) is unchanged', () => {
  it('everything sits on the banner, with the “Online now” line and no score', { timeout: 20000 }, async () => {
    screenWidth(1280);
    renderAt('/members/maya-okafor', 'member');
    const b = await banner();
    expect(b).not.toHaveAttribute('data-compact');
    expect(within(b).getByText('Online now')).toBeInTheDocument();
    expect(b.querySelector('[data-banner-overlay]')).not.toBeNull();
    expect(within(b).getByRole('heading', { level: 1, name: /Maya Okafor/ })).toHaveClass('sm:text-[46px]');
    expect(within(b).getByRole('list', { name: 'Links' })).toHaveClass('flex-wrap');
    expect(screen.queryByRole('img', { name: /out of 100/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Your SparkScore/ })).toBeNull();
  });
});

describe('member since year (Super Admin only)', () => {
  it('a whole year from 2000 to this year; null uses the join year', () => {
    const y = new Date().getFullYear();
    expect(validMemberSinceYear(2000)).toBe(true);
    expect(validMemberSinceYear(y)).toBe(true);
    for (const bad of [1999, y + 1, 2010.5, '2010', null]) expect(validMemberSinceYear(bad)).toBe(false);
    expect(sinceYear({ joinedYear: 2021 })).toBe(2021);
    expect(sinceYear({ joinedYear: 2021, memberSinceYear: 2011 })).toBe(2011);
  });

  it('the Super Admin sets it for someone else; a member is refused, even for themselves; the range is checked', async () => {
    const admin = buildViewer('m-joseph');
    const maya = buildViewer('m-maya');
    expect((await setMemberSince(maya, 'm-maya', 2005)).ok).toBe(false);
    expect((await setMemberSince(admin, 'm-maya', 1999)).ok).toBe(false);
    const r = await setMemberSince(admin, 'm-maya', 2011);
    expect(r).toEqual({ ok: true, value: { memberSinceYear: 2011 } });
  });

  it('the Super Admin changes it from ⋯ and the banner says so; the member has no such item', { timeout: 20000 }, async () => {
    screenWidth(1280);
    const user = userEvent.setup();
    renderAt('/members/maya-okafor', 'admin');
    const menu = await openMenu(user);
    await user.click(within(menu).getByRole('menuitem', { name: 'Member since year…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Member since' }, W);
    await user.type(within(dialog).getByLabelText('Year'), '2011');
    await user.click(within(dialog).getByRole('button', { name: 'Save year' }));
    expect(await within(dialog).findByRole('status')).toHaveTextContent('since 2011');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.querySelector('[data-banner-meta]')!.textContent).toBe('Member since 2011'), W);
  });

  it('the member’s own ⋯ has no Member since item', { timeout: 20000 }, async () => {
    screenWidth(1280);
    const user = userEvent.setup();
    renderAt('/members/maya-okafor', 'member');
    const menu = await openMenu(user);
    expect(within(menu).queryByRole('menuitem', { name: 'Member since year…' })).toBeNull();
  });
});
