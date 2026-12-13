/**
 * Consistent phone and tablet layout (mobile_layout_v2, owner's OK Dec 13, 2026). One switch, in both Super Admin
 * areas, starting off. Off: no data-m2 on <html>, so none of the rules in styles.css apply and every page is as before.
 * On: data-m2 on <html>, the page kind and typing state for the chat button, and the shared pieces.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore, COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { resetDemoLive } from '@/core/live';
import { gateOf, HIERARCHY } from '@/core/modules/hierarchy';
import { MODULE_GROUPS } from '@/core/modules/groups';
import { buildModuleCatalog } from '@/core/modules/catalog';
import { Button, ButtonLink, ChipRow, Hero, PageHeader, TabList } from '@/design-system';
import { isTypingTarget } from './mobileV2';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const W = { timeout: 10000 };
const root = () => document.documentElement;

function renderAt(path: string, accountId = 'lab') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

const turn = (on: boolean) => act(() => {
  adminStore.setModule('mobile_layout_v2', on);
  useSession.setState((s) => ({ storeVersion: s.storeVersion + 1 }));
});

beforeEach(() => { resetDemoLive(); });
afterEach(() => { adminStore.setModule('mobile_layout_v2', false); });

describe('the mobile_layout_v2 switch', () => {
  it('is one lab switch, starts off, and is in the catalog both Super Admin areas read', () => {
    const mod = COMMUNITY_MODULES.find((m) => m.id === 'mobile_layout_v2');
    expect(mod?.label).toBe('Consistent phone and tablet layout');
    expect(MODULES_OFF_BY_DEFAULT.has('mobile_layout_v2')).toBe(true);
    expect(adminStore.isModuleOn('mobile_layout_v2')).toBe(false);
    expect(HIERARCHY.mobile_layout_v2.level).toBe('lab');
    expect(gateOf('mobile_layout_v2')).toBeNull();
    expect(MODULE_GROUPS.some((g) => g.moduleIds.includes('mobile_layout_v2'))).toBe(true);
    // The generated catalog: the data service's /modules and the Super Admin site list it from here, starting off.
    // (catalog.sync.test.ts holds the generated file to this.)
    const row = buildModuleCatalog().modules.find((m) => m.id === 'mobile_layout_v2');
    expect(row).toMatchObject({ defaultOn: false, level: 'lab' });
  });

  it('off: nothing on <html>, and the full Live now card on every page', { timeout: 30000 }, async () => {
    renderAt('/events');
    const bar = await screen.findByRole('region', { name: 'Live now' }, W);
    expect(bar).not.toHaveAttribute('data-live-strip');
    expect(root().dataset.m2).toBeUndefined();
    expect(root().dataset.m2Page).toBeUndefined();
  });

  it('on: data-m2 and the page kind on <html>, a 48px Live strip off Home, and the full card on Home', { timeout: 30000 }, async () => {
    await turn(true);
    const router = renderAt('/events');
    const strip = await screen.findByRole('region', { name: 'Live now' }, W);
    await waitFor(() => expect(screen.getByRole('region', { name: 'Live now' })).toHaveAttribute('data-live-strip'), W);
    expect(strip).toHaveClass('h-12');
    expect(within(screen.getByRole('region', { name: 'Live now' })).getByRole('link', { name: /Watch/ })).toHaveClass('ifc-hit');
    expect(root().dataset.m2).toBe('on');
    expect(root().dataset.m2Page).toBe('other');

    await act(() => router.navigate('/'));
    await waitFor(() => expect(root().dataset.m2Page).toBe('home'), W);
    await waitFor(() => expect(screen.getByRole('region', { name: 'Live now' })).not.toHaveAttribute('data-live-strip'), W);

    await act(() => router.navigate('/messages'));
    await waitFor(() => expect(root().dataset.m2Page).toBe('messages'), W);

    await turn(false);
    await waitFor(() => expect(root().dataset.m2).toBeUndefined(), W);
    expect(root().dataset.m2Page).toBeUndefined();
  });

  it('on: marks <html> while someone types, so the closed chat button steps aside', { timeout: 30000 }, async () => {
    await turn(true);
    renderAt('/search', 'member');
    const box = await screen.findByRole('searchbox', {}, W).catch(() => screen.findAllByRole('textbox', {}, W).then((all) => all[0]!));
    act(() => { box.focus(); });
    await waitFor(() => expect(root().dataset.m2Typing).toBe('on'), W);
    act(() => { box.blur(); fireEvent.focusOut(box); });
    await waitFor(() => expect(root().dataset.m2Typing).toBeUndefined(), W);
    // The round button carries the class the CSS hides; the dock says whether it is open.
    const fab = await screen.findByRole('button', { name: /Open chats|Minimise chats/ }, W);
    expect(fab).toHaveClass('ifc-chat-fab');
    expect(fab.closest('[data-chat-dock]')).not.toHaveAttribute('data-open');
  });
});

describe('typing targets', () => {
  it('text fields and text areas count; buttons, checkboxes and ranges do not', () => {
    const make = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild!; };
    expect(isTypingTarget(make('<input type="text">'))).toBe(true);
    expect(isTypingTarget(make('<input type="search">'))).toBe(true);
    expect(isTypingTarget(make('<textarea></textarea>'))).toBe(true);
    expect(isTypingTarget(make('<div contenteditable="true"></div>'))).toBe(true);
    expect(isTypingTarget(make('<input type="checkbox">'))).toBe(false);
    expect(isTypingTarget(make('<input type="range">'))).toBe(false);
    expect(isTypingTarget(make('<button>Go</button>'))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe('the shared pieces', () => {
  it('Button and ButtonLink carry one of three sizes, 44px by default', () => {
    render(<MemoryRouter><Button>Save</Button><Button size="sm">Chip</Button><Button size="lg">Join</Button><ButtonLink to="/x" size="lg">Go</ButtonLink></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveClass('ifc-btn-md');
    expect(screen.getByRole('button', { name: 'Chip' })).toHaveClass('ifc-btn-sm');
    expect(screen.getByRole('button', { name: 'Join' })).toHaveClass('ifc-btn-lg');
    expect(screen.getByRole('link', { name: 'Go' })).toHaveClass('ifc-btn-lg');
  });

  it('PageHeader titles share one class; TabList and ChipRow rows share another', () => {
    render(<>
      <PageHeader title="Events" eyebrow="Community">Intro</PageHeader>
      <TabList tabs={['Posts', 'Members'] as const} current="Posts" onChange={() => {}} label="Room views" />
      <ChipRow label="Event types"><button type="button" aria-pressed="true">All</button><button type="button" aria-pressed="false">Workshops</button></ChipRow>
    </>);
    expect(screen.getByRole('heading', { level: 1, name: 'Events' })).toHaveClass('ifc-page-title');
    expect(screen.getByRole('tablist', { name: 'Room views' })).toHaveClass('ifc-chip-row');
    // Off, the row keeps the wrapping classes the page gave it.
    const chips = screen.getByRole('group', { name: 'Event types' });
    expect(chips).toHaveClass('ifc-chip-row');
  });

  it('Hero: a picture behind the content; without one, never an empty block', () => {
    const { rerender, container } = render(<Hero image={<img alt="" src="/x.jpg" />}><h1>Chicago</h1></Hero>);
    expect(container.querySelector('.ifc-hero-image img')).not.toBeNull();
    expect(container.querySelector('.ifc-hero')).not.toHaveAttribute('data-hero-empty');
    rerender(<Hero image={null}><h1>Chicago</h1></Hero>);
    expect(container.querySelector('.ifc-hero-image')).toBeNull();
    expect(container.querySelector('.ifc-hero')).toHaveAttribute('data-hero-empty');
    expect(screen.getByRole('heading', { name: 'Chicago' })).toBeInTheDocument();
    rerender(<Hero image={null} />);
    expect(container.querySelector('.ifc-hero')).toBeNull();
  });
});
