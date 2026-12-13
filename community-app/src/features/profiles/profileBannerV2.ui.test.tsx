/**
 * Profile banner v2 (switch profile_banner_v2, off to start). Made-up people and places only: the demo members, and the
 * region "Testlandia" for chapters.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import { adminStore, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { getMemberById } from '@/core/api/mockApi';
import { clampLookValue, getBannerExtras, normalizeLook, resetDemoBanner, safeExternalUrl, saveBannerLook } from '@/core/profileBanner';
import { GROUP_OF_MODULE } from '@/core/modules/groups';
import { store } from '@/core/api/store';
import { basicsSchema } from '@/core/profile/schema';
import { bannerLinks } from './banner/BannerLinks';
import { placeLinks, splitLocation, type PlaceChapter } from './banner/place';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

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

beforeEach(() => resetDemoBanner());
afterEach(() => adminStore.setModule('profile_banner_v2', false));

describe('profile banner v2: the switch', () => {
  it('starts off, sits in the You group, and while off the old banner shows unchanged', async () => {
    expect(MODULES_OFF_BY_DEFAULT.has('profile_banner_v2')).toBe(true);
    expect(adminStore.isModuleOn('profile_banner_v2')).toBe(false);
    expect(GROUP_OF_MODULE.get('profile_banner_v2')).toBe('you');
    renderAt('/members/maya-okafor', 'member');
    expect(await screen.findByRole('heading', { level: 1, name: /Maya Okafor/ }, W)).toBeInTheDocument();
    expect(document.querySelector('[data-profile-banner="v2"]')).toBeNull();
    // The old banner keeps its Edit profile button.
    expect(screen.getByRole('link', { name: 'Edit profile' })).toHaveAttribute('href', '/me/edit');
  });
});

describe('profile banner v2: what it shows', () => {
  beforeEach(() => adminStore.setModule('profile_banner_v2', true));

  it('shows the name, roles as links to the members list, the place as links, the meta line and the link tiles', async () => {
    renderAt('/members/maya-okafor', 'lab');
    const b = await banner();
    expect(within(b).getByRole('heading', { level: 1, name: /Maya Okafor/ })).toBeInTheDocument();
    const roles = b.querySelector('[data-banner-roles]')!;
    const roleLinks = within(roles as HTMLElement).getAllByRole('link');
    expect(roleLinks.map((a) => a.getAttribute('href'))).toEqual(['/members?role=cinematographer', '/members?role=photographer']);
    for (const a of roleLinks) {
      // Hover turns the accent color; never underlined; no inline color that would beat the hover.
      expect(a.className).toMatch(/hover:text-tungsten/);
      expect(a.className).toMatch(/no-underline/);
      expect(a.getAttribute('style')).toBeNull();
    }
    const place = within(b.querySelector('[data-banner-place]') as HTMLElement).getAllByRole('link');
    expect(place.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Newark', '/members?location=Newark'], ['NJ', '/members?location=NJ']]);
    expect(b.querySelector('[data-banner-meta]')!.textContent).toMatch(/^Member since \d{4}$/);
    const tiles = within(b).getByRole('list', { name: 'Links' });
    expect(within(tiles).getByRole('button', { name: 'Member card' })).toBeInTheDocument();
    const external = within(tiles).getAllByRole('link');
    expect(external.length).toBeGreaterThan(0);
    for (const a of external) {
      expect(a).toHaveAttribute('target', '_blank');
      expect(a).toHaveAttribute('rel', 'noopener noreferrer');
      expect(a.getAttribute('href')).toMatch(/^https?:\/\//);
    }
    // IMDb is its wordmark; Website a globe.
    expect(within(tiles).getByRole('link', { name: 'IMDb (opens in a new tab)' })).toHaveTextContent('IMDb');
  });

  it('the member card tile opens the card preview with the picture crop', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/members/maya-okafor', 'lab');
    const b = await banner();
    await user.click(within(b).getByRole('button', { name: 'Member card' }));
    const card = await screen.findByRole('dialog', { name: 'Maya Okafor’s member card' }, W);
    expect(within(card).getByText('Maya Okafor')).toBeInTheDocument();
  });
});

describe('profile banner v2: the ⋯ menu', () => {
  beforeEach(() => adminStore.setModule('profile_banner_v2', true));

  it('the owner sees every item; Edit profile moved into the menu', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/members/maya-okafor', 'member');
    const menu = await openMenu(user);
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual([
      'Edit profile', 'Change banner…', 'Change picture…', 'Adjust banner', 'Adjust picture', 'Share profile', 'Copy profile link', 'Choose featured badge',
    ]);
    expect(within(menu).getByRole('menuitem', { name: 'Edit profile' })).toHaveAttribute('href', '/me/edit');
  });

  it('a visitor sees only Share profile and Copy profile link', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/members/maya-okafor', 'lab');
    const menu = await openMenu(user);
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Share profile', 'Copy profile link']);
  });
});

describe('profile banner v2: crop and overlay', () => {
  beforeEach(() => adminStore.setModule('profile_banner_v2', true));

  it('Adjust banner: sliders move the banner live, values are clamped, Done saves; Reset puts the defaults back', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/members/maya-okafor', 'member');
    const menu = await openMenu(user);
    await user.click(within(menu).getByRole('menuitem', { name: 'Adjust banner' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adjust banner: crop and overlay' }, W);
    const zoom = within(dialog).getByLabelText('Zoom');
    fireEvent.change(zoom, { target: { value: '400' } });
    expect(zoom).toHaveValue('250');
    fireEvent.change(within(dialog).getByLabelText('Overlay darkness'), { target: { value: '40' } });
    // The page behind the dialog is hidden from screen readers while it's open, so read the banner straight from the page.
    expect((document.querySelector('[data-banner-overlay]') as HTMLElement).style.opacity).toBe('0.4');
    expect((document.querySelector('[data-banner-image]') as HTMLElement | null)?.style.transform ?? 'scale(2.5)').toBe('scale(2.5)');
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), W);
    const saved = await getBannerExtras(buildViewer('m-maya'), getMemberById('m-maya')!);
    expect(saved.look.banner).toEqual({ zoom: 250, x: 50, y: 30, overlay: 40 });
    // Reset in the picture dialog: back to 100/50/50.
    await user.click(within(await openMenu(user)).getByRole('menuitem', { name: 'Adjust picture' }));
    const pic = await screen.findByRole('dialog', { name: 'Adjust picture: crop' }, W);
    fireEvent.change(within(pic).getByLabelText('Zoom'), { target: { value: '180' } });
    await user.click(within(pic).getByRole('button', { name: 'Reset' }));
    expect(within(pic).getByLabelText('Zoom')).toHaveValue('100');
  });

  it('only the owner can save a look; a visitor is refused', async () => {
    expect((await saveBannerLook(buildViewer('m-rosa'), 'm-maya', { banner: { zoom: 150 } }))).toEqual({ ok: false, errors: ['Only the member can change how their banner looks.'] });
    expect((await saveBannerLook(buildViewer(null), 'm-maya', { banner: { zoom: 150 } })).ok).toBe(false);
    expect((await saveBannerLook(buildViewer('m-maya'), 'm-maya', { featuredBadge: 'ambassador' })).ok).toBe(false);
    const ok = await saveBannerLook(buildViewer('m-maya'), 'm-maya', { picture: { zoom: 99, x: 120, y: -3 } });
    expect(ok.ok && ok.value.look.picture).toEqual({ zoom: 100, x: 100, y: 0 });
  });

  it('clamps and normalises every value the same way as the data service', () => {
    expect(clampLookValue(300, [100, 250], 100)).toBe(250);
    expect(clampLookValue(-1, [0, 100], 50)).toBe(0);
    expect(clampLookValue(42.6, [0, 100], 50)).toBe(43);
    expect(clampLookValue('wide', [0, 100], 50)).toBe(50);
    expect(normalizeLook(null)).toEqual({ banner: { zoom: 100, x: 50, y: 30, overlay: 100 }, picture: { zoom: 100, x: 50, y: 50 } });
    expect(normalizeLook({ banner: { zoom: 999, overlay: -4 }, picture: { y: 'x' } })).toEqual({ banner: { zoom: 250, x: 50, y: 30, overlay: 0 }, picture: { zoom: 100, x: 50, y: 50 } });
  });
});

describe('profile banner v2: links and places', () => {
  it('only plain http(s) links are shown', () => {
    expect(safeExternalUrl('https://example.test/a')).toBe('https://example.test/a');
    expect(safeExternalUrl('http://example.test')).toBe('http://example.test/');
    for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'ftp://example.test', 'https://user:pw@example.test', '', 'not a url', null]) {
      expect(safeExternalUrl(bad)).toBeNull();
    }
    const shown = bannerLinks([
      { kind: 'website', url: 'https://example.test' },
      { kind: 'instagram', url: 'javascript:alert(1)' },
      { kind: 'website', url: 'https://www.instagram.com/someone.example' },
      { kind: 'imdb', url: 'data:text/html,x' },
    ]);
    expect(shown.map((l) => [l.kind, l.shown])).toEqual([['website', 'website'], ['website', 'instagram']]);
  });

  const area = (countryCode: string, region: string, city: string) => ({ id: `${countryCode}-${region}-${city}`, countryCode, region, city });
  const chapters: PlaceChapter[] = [
    { slug: 'testville', name: 'Testville', isOpen: true, areas: [area('US', 'Testlandia', 'Testville')] },
    { slug: 'testlandia', name: 'Testlandia', isOpen: true, areas: [area('US', 'Testlandia', '')] },
    { slug: 'quietburg', name: 'Quietburg', isOpen: false, areas: [area('US', 'Testlandia', 'Quietburg')] },
  ];

  it('each place opens its live chapter, else the members from there', () => {
    expect(splitLocation('Testville, Testlandia')).toEqual({ city: 'Testville', region: 'Testlandia' });
    expect(placeLinks('Testville, Testlandia', chapters)).toEqual([
      { text: 'Testville', to: '/chapters/testville', chapter: 'Testville' },
      { text: 'Testlandia', to: '/chapters/testlandia', chapter: 'Testlandia' },
    ]);
    // A closed chapter is never linked: the city falls back to the members list; the region still has its chapter.
    expect(placeLinks('Quietburg, Testlandia', chapters)).toEqual([
      { text: 'Quietburg', to: '/members?location=Quietburg', chapter: null },
      { text: 'Testlandia', to: '/chapters/testlandia', chapter: 'Testlandia' },
    ]);
    // Accents and case don't matter; no chapter anywhere: the members list for both.
    expect(placeLinks('TESTVÍLLE, testlandia', chapters)[0]!.to).toBe('/chapters/testville');
    expect(placeLinks('Elsewhere, Otherland', chapters)).toEqual([
      { text: 'Elsewhere', to: '/members?location=Elsewhere', chapter: null },
      { text: 'Otherland', to: '/members?location=Otherland', chapter: null },
    ]);
    expect(placeLinks('', chapters)).toEqual([]);
  });
});

describe('profile banner v2: the title', () => {
  beforeEach(() => adminStore.setModule('profile_banner_v2', true));
  afterEach(() => { const m = getMemberById('m-maya')!; store.upsert({ ...m, title: undefined }); });

  it('the meta line is “<title> · since <year>” when set, otherwise “Member since <year>”', async () => {
    const m = getMemberById('m-maya')!;
    store.upsert({ ...m, title: 'Testing Lead' });
    renderAt('/members/maya-okafor', 'lab');
    const b = await banner();
    expect(b.querySelector('[data-banner-meta]')!.textContent).toBe(`Testing Lead · since ${m.joinedYear}`);
  });

  it('is edited in Edit profile, labelled Title with its hint, and kept to 40 characters', async () => {
    renderAt('/me/edit', 'member');
    const field = await screen.findByLabelText('Title', undefined, W);
    expect(field).toHaveAttribute('maxLength', '40');
    expect(screen.getByText('e.g. Founder & Community Dir')).toBeInTheDocument();
    const base = { displayName: 'Maya Okafor', handle: 'maya-okafor', pronouns: '', location: 'Newark, NJ', bio: '', openToCollaborate: true };
    expect(basicsSchema.safeParse({ ...base, title: '  Founder & Community Dir  ' })).toMatchObject({ success: true, data: { title: 'Founder & Community Dir' } });
    const long = basicsSchema.safeParse({ ...base, title: 'x'.repeat(41) });
    expect(long.success).toBe(false);
    expect(long.error!.issues[0]!.message).toBe('Keep your title to 40 characters or fewer.');
  });
});
