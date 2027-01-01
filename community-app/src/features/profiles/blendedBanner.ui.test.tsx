/**
 * The blended member banner (kit feature profile_banner_blend, BANNER-001): off, banner v2 is as it was; on, one badge row,
 * the connections line, one gold button, and nothing of who is connected with whom for a visitor or once a member hides it.
 * Made-up demo people only; no real member data.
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
import { getMyBadges, pinMyBadge } from '@/core/badges';
import { resetDemoBadges } from '@/core/badges/mockBadges';
import { resetDemoConnections } from '@/core/connections/mockConnections';
import { useOnline } from '@/core/community/onlineStore';
import { getFilm, reviewFilm, setBlocked, updateFilm } from '@/core/collab';
import { resetDemoCollab } from '@/core/collab/mockCollab';
import { useLayoutStore, type LayoutChoice } from '@/core/layout';
import { resetDemoBanner } from '@/core/profileBanner';
import { getBannerBlend, resetDemoBlend, setShowConnections } from '@/core/profileBanner/blend';
import { useSettingsStore } from '@/core/settings/settingsStore';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const realMatchMedia = window.matchMedia;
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
const T = { timeout: 20000 };
const banner = (name = 'Maya Okafor') => screen.findByRole('region', { name: `${name}’s profile banner` }, W);
const line = () => document.querySelector('[data-banner-connections]');
const SWITCHES = ['profile_banner_v2', 'profile_banner_blend', 'badges', 'screening_film_details'] as const;
const maya = () => buildViewer('m-maya');

beforeEach(() => {
  resetDemoBanner(); resetDemoBlend(); resetDemoBadges(); resetDemoConnections(); resetDemoCollab();
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
  for (const id of SWITCHES) adminStore.setModule(id, true);
  useOnline.setState({ ids: new Set(['m-maya']) });
});
afterEach(() => {
  window.matchMedia = realMatchMedia;
  useSettingsStore.getState().reset();
  for (const id of SWITCHES) adminStore.setModule(id, false);
  useLayoutStore.setState({ choice: 'studio', openGroups: {} });
  useOnline.setState({ ids: new Set() });
});

describe('the blended banner: its switch', () => {
  it('off: banner v2 and the page’s own Badges row are as before, and nobody’s connections show', T, async () => {
    adminStore.setModule('profile_banner_blend', false);
    await getMyBadges(maya()); await pinMyBadge(maya(), 'first_connection', true);
    renderAt('/members/maya-okafor', 'lab');
    const b = await banner();
    expect(b.querySelector('[data-blend]')).toBeNull();
    expect(line()).toBeNull();
    expect(await within(b).findByRole('button', { name: /badge: see all badges/i }, W)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Badges' }, W)).toBeInTheDocument();
  });

  it('does nothing by itself: without banner v2 the earlier header stays', T, async () => {
    adminStore.setModule('profile_banner_v2', false);
    renderAt('/members/maya-okafor', 'lab');
    await screen.findByRole('heading', { level: 1, name: /Maya Okafor/ }, W);
    expect(document.querySelector('[data-blend]')).toBeNull();
    expect(line()).toBeNull();
  });
});

describe.each<LayoutChoice>(['studio', 'classic'])('the blended banner on the %s profile', (choice) => {
  beforeEach(() => useLayoutStore.setState({ choice, openGroups: {} }));

  it('shows the count and faces to a signed-in member, each opening a profile', T, async () => {
    renderAt('/members/maya-okafor', 'lab');
    const b = await banner();
    const faces = await within(b).findByRole('list', { name: 'Some of Maya Okafor’s connections' }, W);
    expect(line()).toHaveTextContent('1 connection');
    const theo = within(faces).getByRole('link', { name: 'Theo Marsh' });
    expect(theo).toHaveAttribute('href', '/members/theo-marsh');
    // Someone else's line has no private note and is not a link to their list.
    expect(line()).not.toHaveTextContent('Only you see this');
    expect(within(line() as HTMLElement).queryByRole('link', { name: /connection/ })).toBeNull();
  });

  it('puts badges in one row, once: no pill by the name, no second Badges row', T, async () => {
    await getMyBadges(maya()); await pinMyBadge(maya(), 'first_connection', true);
    renderAt('/members/maya-okafor', 'lab');
    const b = await banner();
    const row = await within(b).findByRole('list', { name: 'Badges and laurels' }, W);
    expect(within(row).getByText('Featured')).toBeInTheDocument();
    expect(within(b).queryByRole('button', { name: /badge: see all badges/i })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Badges' })).toBeNull();
    await userEvent.setup().click(within(b).getByRole('button', { name: 'Details' }));
    expect(await screen.findByRole('dialog', { name: /Maya/ }, W)).toBeInTheDocument();
  });

  it('a signed-out visitor gets no count, no faces and no badge row', T, async () => {
    renderAt('/members/maya-okafor', 'visitor');
    expect(await screen.findByRole('heading', { level: 1, name: /Maya Okafor/ }, W)).toBeInTheDocument();
    expect(line()).toBeNull();
    expect(document.querySelector('[data-banner-awards]')).toBeNull();
    expect(screen.queryByText(/Theo Marsh/)).toBeNull();
  });
});

describe('the blended banner: laurels, buttons and phones', () => {
  it('a film’s festivals show as laurels, all of them in the pop-up', T, async () => {
    renderAt('/members/amara-lin', 'lab');
    const b = await banner('Amara Lin');
    const row = await within(b).findByRole('list', { name: 'Badges and laurels' }, W);
    expect(within(row).getByText('Official Selection')).toBeInTheDocument();
    expect(within(row).getByText('Hudson Shorts Night 2025')).toBeInTheDocument();
    await userEvent.setup().click(within(b).getByRole('button', { name: /^See all 3/ }));
    const sheet = await screen.findByRole('dialog', undefined, W);
    expect(within(sheet).getByRole('heading', { name: 'Festival laurels' })).toBeInTheDocument();
    expect(within(sheet).getByText('Garden State Film Days 2025')).toBeInTheDocument();
  });

  it('Share is a button on a wide screen; on a phone it is in ⋯ and the roles are short', T, async () => {
    renderAt('/members/maya-okafor', 'lab');
    expect(within(await banner()).getByRole('button', { name: 'Share Maya Okafor’s profile' })).toBeInTheDocument();
  });

  it('phone: compact, short role titles, up to six faces, the badge row scrolls sideways', T, async () => {
    screenWidth(390);
    renderAt('/members/maya-okafor', 'lab');
    const b = await banner();
    expect(b).toHaveAttribute('data-compact');
    expect(b.querySelector('[data-blend="phone"]')).not.toBeNull();
    expect(b.querySelector('[data-banner-roles]')).toHaveTextContent('DoP');
    expect(b.querySelector('[data-banner-roles]')).toHaveClass('truncate');
    expect(within(b).queryByRole('button', { name: /Share/ })).toBeNull();
    await waitFor(() => expect(line()).toHaveTextContent('1 connection'), W);
  });

  // The row may break onto a second line when it's crowded; Share and ⋯ (on a phone, the last button and ⋯) go together.
  // Their places on screen are checked in a real browser: e2e/blended-banner.spec.ts.
  it.each([['your own profile', 'maya-okafor', 'Maya Okafor'], ['another member’s', 'amara-lin', 'Amara Lin']])('⋯ is held beside Share: %s', T, async (_who, handle, name) => {
    renderAt(`/members/${handle}`, 'member');
    const b = await banner(name);
    const dots = within(b).getByRole('button', { name: 'More' });
    expect(dots.previousElementSibling).toBe(within(b).getByRole('button', { name: `Share ${name}’s profile` }));
    expect(dots.parentElement).toHaveAttribute('data-banner-pair');
    expect(dots.parentElement).not.toHaveClass('flex-wrap');
  });

  it('on a phone ⋯ is held beside the last button', T, async () => {
    screenWidth(344);
    useSettingsStore.getState().update('m-amara', (st) => ({ ...st, privacy: { ...st.privacy, whoCanMessage: 'everyone' } }));
    renderAt('/members/amara-lin', 'member');
    const b = await banner('Amara Lin');
    const message = await within(b).findByRole('button', { name: 'Message Amara Lin' }, W);
    const pair = within(b).getByRole('button', { name: 'More' }).parentElement as HTMLElement;
    expect(pair).toHaveAttribute('data-banner-pair');
    expect(pair).toContainElement(message);
    expect(within(pair).getAllByRole('button')).toHaveLength(2);
  });

  it('staff links are in ⋯, not beside the gold button', T, async () => {
    renderAt('/members/maya-okafor', 'admin');
    const b = await banner();
    expect(within(b.querySelector('[data-banner-actions]') as HTMLElement).queryByRole('link', { name: 'Edit' })).toBeNull();
    await userEvent.setup().click(within(b).getByRole('button', { name: 'More' }));
    const menu = await screen.findByRole('menu', undefined, W);
    expect(within(menu).getAllByRole('menuitem').some((i) => i.getAttribute('href') === '/members/maya-okafor/edit')).toBe(true);
  });
});

describe('Show my connections', () => {
  it('a member hides theirs in Settings; others see none, and they see their own marked', T, async () => {
    const user = userEvent.setup();
    renderAt('/settings', 'member');
    const control = await screen.findByRole('switch', { name: 'Show my connections' }, { timeout: 8000 });
    expect(control).toBeChecked();
    await user.click(control);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Show my connections' })).not.toBeChecked(), W);
    expect((await getBannerBlend(buildViewer('m-rosa'), 'm-maya')).connections).toBeNull();
    expect((await getBannerBlend(buildViewer('m-joseph'), 'm-maya')).connections).toBeNull();
    // And she isn't on Theo's.
    expect((await getBannerBlend(buildViewer('m-rosa'), 'm-theo')).connections).toEqual({ count: 0, faces: [] });
    expect((await getBannerBlend(maya(), 'm-maya'))).toMatchObject({ connections: { count: 1 }, showConnections: false });
  });

  it('the owner of a hidden line is told only they see it', T, async () => {
    await setShowConnections(maya(), false);
    renderAt('/members/maya-okafor', 'member');
    await banner();
    await waitFor(() => expect(line()).toHaveTextContent('Only you see this'), W);
  });

  it('has no setting while the switch is off', T, async () => {
    adminStore.setModule('profile_banner_blend', false);
    renderAt('/settings', 'member');
    await screen.findByRole('combobox', { name: 'Email summary' }, { timeout: 8000 });
    expect(screen.queryByRole('switch', { name: 'Show my connections' })).toBeNull();
  });

  it('a block hides the line both ways, and a visitor is answered with nothing', async () => {
    expect(await getBannerBlend(buildViewer(null), 'm-maya')).toEqual({ connections: null, laurels: [] });
    await setBlocked(buildViewer('m-rosa'), 'm-maya', true);
    expect((await getBannerBlend(buildViewer('m-rosa'), 'm-maya')).connections).toBeNull();
    expect((await getBannerBlend(maya(), 'm-rosa')).connections).toBeNull();
  });

  it('a film credit across a block gives no laurel', async () => {
    adminStore.setModule('screening_film_details', true);
    const rosas = async () => (await getBannerBlend(maya(), 'm-rosa')).laurels.map((l) => l.festival);
    expect(await rosas()).toContain('Hudson Shorts Night'); // Amara's film credits her
    await setBlocked(buildViewer('m-rosa'), 'm-amara', true);
    expect(await rosas()).not.toContain('Hudson Shorts Night');
  });

  it('an award added to a listed film waits for the team before it reaches a credited member', async () => {
    adminStore.setModule('screening_film_details', true);
    const amara = buildViewer('m-amara');
    const sam = buildViewer('m-sam'); // a moderator
    const rosas = async () => (await getBannerBlend(maya(), 'm-rosa')).laurels.map((l) => l.festival);
    const read = async (v = sam) => (await getFilm(v, 'film-late-shift'))!;
    const f = await read(amara);
    const words = { title: f.title, logline: f.logline, runtimeMinutes: f.runtimeMinutes, credits: f.credits, feedbackWanted: f.feedbackWanted };
    const r = await updateFilm(amara, f.id, { ...words, laurels: [...f.details!.laurels, { festival: 'Made Up Fest', award: 'Grand Prize', year: 2026 }] });
    expect(r.ok).toBe(true);
    expect(await rosas()).toContain('Hudson Shorts Night');
    expect(await rosas()).not.toContain('Made Up Fest');
    expect((await getBannerBlend(maya(), 'm-amara')).laurels.map((l) => l.festival)).toContain('Made Up Fest');
    expect([(await read()).awardsWaiting, (await read(amara)).awardsWaiting, (await read(maya())).awardsWaiting]).toEqual([true, true, undefined]);
    expect((await reviewFilm(sam, f.id, 'listed', '')).ok).toBe(true);
    expect(await rosas()).toContain('Made Up Fest');
    expect((await read()).awardsWaiting).toBeUndefined();
  });
});
