/**
 * The chapter directory by place (switch chapter_directory, on; owner Dec 13, 2026) and the "No chapter yet" hints
 * (switch chapter_gap_hints, off to start). Nothing is linked by hand: every chapter is placed from its areas. Made-up
 * places only: country ZZ, Teststate, Testcity; never a real chapter or NYC.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import {
  addChapterArea, chapterDirectory, chapterTrail, listChapterGaps, localChaptersIn, placeAnchor, saveChapter, type Chapter,
} from '@/core/chapters';
import { countryName } from '@/core/location';
import { TESTVILLE_DRAFT } from '@/test/chapterFixtures';

const W = { timeout: 8000 };
const admin = () => buildViewer('m-joseph');
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}
async function made(slug: string, name: string, areas: [string, string, string][]) {
  const r = await saveChapter(admin(), null, { ...TESTVILLE_DRAFT, slug, name, area: name, isOpen: true });
  if (!r.ok) throw new Error(r.errors.join(' '));
  for (const [countryCode, region, city] of areas) {
    const a = await addChapterArea(admin(), r.value.id, { countryCode, region, city });
    if (!a.ok) throw new Error(a.errors.join(' '));
  }
}
/** Testlandia (all of ZZ), Teststate (a region), Testcity (a city in it), Testlone (no area yet). */
async function places(extra: Record<string, boolean> = {}) {
  adminStore.replaceModules({ chapters: true, ...extra });
  await made('testlandia', 'Testlandia', [['ZZ', '', '']]);
  await made('teststate', 'Teststate', [['ZZ', 'Teststate', '']]);
  await made('testcity', 'Testcity', [['ZZ', 'Teststate', 'Testcity'], ['ZZ', 'Teststate', 'Testvillage']]);
  await made('testlone', 'Testlone', []);
}

afterEach(() => cleanup());

describe('the directory rules', () => {
  const ch = (id: string, areas: [string, string, string][]) =>
    ({ id, name: id, slug: id, areas: areas.map(([countryCode, region, city], i) => ({ id: `${id}${i}`, countryCode, region, city })) }) as unknown as Chapter;
  const list = [
    ch('us', [['US', '', '']]), ch('nj', [['US', 'New Jersey', '']]), ch('newark', [['US', 'New Jersey', 'Newark']]),
    ch('two', [['US', 'new jersey', 'Elizabeth'], ['US', 'New Jersey', 'Trenton'], ['FR', 'Île-de-France', 'Paris']]),
    ch('uk', [['GB', '', '']]), ch('none', []),
  ];

  it('places each chapter from its areas: countrywide, statewide, city; once per place; unplaced apart', () => {
    const dir = chapterDirectory(list, (c) => ({ US: 'United States', GB: 'United Kingdom', FR: 'France' })[c] ?? c);
    expect(dir.countries.map((c) => c.code)).toEqual(['FR', 'GB', 'US']);
    const us = dir.countries.find((c) => c.code === 'US')!;
    expect(us.countrywide.map((x) => x.id)).toEqual(['us']);
    expect(us.regions.map((r) => r.name)).toEqual(['New Jersey']);
    expect(us.regions[0]!.regional.map((x) => x.id)).toEqual(['nj']);
    expect(us.regions[0]!.local.map((x) => [x.chapter.id, x.cities])).toEqual([['newark', ['Newark']], ['two', ['Elizabeth', 'Trenton']]]);
    expect(dir.countries.find((c) => c.code === 'FR')!.regions[0]!.local.map((x) => x.chapter.id)).toEqual(['two']);
    expect(dir.unplaced.map((x) => x.id)).toEqual(['none']);
  });

  it('works out a breadcrumb and the chapters inside a wide one', () => {
    const at = (id: string) => list.find((c) => c.id === id)!;
    expect(chapterTrail(list, at('newark')).map((s) => [s.region || s.countryCode, s.chapter?.id ?? null])).toEqual([['US', 'us'], ['New Jersey', 'nj']]);
    expect(chapterTrail(list, at('nj')).map((s) => s.chapter?.id)).toEqual(['us']);
    expect(chapterTrail(list, at('us'))).toEqual([]);
    expect(localChaptersIn(list, at('us')).map((x) => x.id)).toEqual(['nj', 'newark', 'two']);
    expect(localChaptersIn(list, at('nj')).map((x) => x.id)).toEqual(['newark', 'two']);
    expect(localChaptersIn(list, at('newark'))).toEqual([]);
    expect([placeAnchor('US'), placeAnchor('US', 'New Jersey'), placeAnchor('FR', 'Île-de-France')]).toEqual(['place-us', 'place-us-new-jersey', 'place-fr-ile-de-france']);
  });
});

describe('the Chapters page by place', () => {
  it('shows country, then region, then chapters, with countrywide and statewide chapters marked', { timeout: 20000 }, async () => {
    await places();
    useSession.setState({ accountId: 'member' });
    renderAt('/chapters');
    const dir = await screen.findByRole('group', { name: 'Chapters by place' }, W);
    const country = within(dir).getByRole('region', { name: countryName('ZZ') });
    expect(within(country).getByRole('list', { name: `Chapters in ${countryName('ZZ')}` })).toHaveTextContent('TestlandiaCountrywide chapter');
    const region = within(country).getByRole('list', { name: 'Chapters in Teststate' });
    expect(within(region).getAllByRole('link').map((l) => l.textContent)).toEqual(['Teststate', 'Testcity']);
    expect(region).toHaveTextContent('TeststateStatewide chapter');
    expect(within(dir).getByRole('list', { name: 'More chapters' })).toHaveTextContent('Testlone');
    expect(screen.queryByRole('list', { name: 'All chapters' })).not.toBeInTheDocument();
  });

  it('gives a city chapter its breadcrumb, and a wide chapter its local chapters', { timeout: 20000 }, async () => {
    await places();
    useSession.setState({ accountId: 'member' });
    renderAt('/chapters/testcity');
    const trail = await screen.findByRole('navigation', { name: 'Where this chapter is' }, W);
    expect(within(trail).getAllByRole('link').map((l) => [l.textContent, l.getAttribute('href')]))
      .toEqual([[countryName('ZZ'), '/chapters/testlandia'], ['Teststate', '/chapters/teststate']]);
    cleanup();
    renderAt('/chapters/testlandia');
    const here = await screen.findByRole('list', { name: 'Local chapters in Testlandia' }, W);
    expect(within(here).getAllByRole('link').map((l) => l.textContent)).toEqual(['Teststate', 'Testcity']);
    expect(here).toHaveTextContent('Testcity · Open · 0 members');
    expect(screen.queryByRole('navigation', { name: 'Where this chapter is' })).not.toBeInTheDocument();
  });

  it('falls back to the plain list, with no breadcrumb, while chapter_directory is off', { timeout: 20000 }, async () => {
    await places({ chapter_directory: false });
    useSession.setState({ accountId: 'member' });
    renderAt('/chapters');
    expect(await screen.findByRole('list', { name: 'All chapters' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Chapters by place' })).not.toBeInTheDocument();
    cleanup();
    renderAt('/chapters/testcity');
    expect(await screen.findByRole('heading', { name: 'Testcity', level: 1 }, W)).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Where this chapter is' })).not.toBeInTheDocument();
  });
});

describe('No chapter yet hints', () => {
  it('stay hidden while the switch is off (it starts off)', { timeout: 20000 }, async () => {
    await places();
    useSession.setState({ accountId: 'admin' });
    renderAt('/chapters');
    await screen.findByRole('group', { name: 'Chapters by place' }, W);
    expect(screen.queryByRole('heading', { name: 'No chapter yet' })).not.toBeInTheDocument();
    expect(await listChapterGaps(admin())).toEqual([]);
  });

  it('show the Super Admin counts, never to a member', { timeout: 20000 }, async () => {
    await places({ chapter_gap_hints: true });
    useSession.setState({ accountId: 'admin' });
    renderAt('/chapters');
    expect(await screen.findByRole('heading', { name: 'No chapter yet' }, W)).toBeInTheDocument();
    for (const g of await listChapterGaps(admin())) expect(Number.isInteger(g.members) && g.members > 0).toBe(true);
    cleanup();
    useSession.setState({ accountId: 'member' });
    renderAt('/chapters');
    await screen.findByRole('group', { name: 'Chapters by place' }, W);
    expect(screen.queryByRole('heading', { name: 'No chapter yet' })).not.toBeInTheDocument();
    expect(await listChapterGaps(buildViewer('m-maya'))).toEqual([]);
  });
});
