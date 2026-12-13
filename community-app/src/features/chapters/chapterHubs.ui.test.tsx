/**
 * Chapter hubs (Joey, Dec 13, 2026): a statewide chapter lists the local chapters under it, each local chapter links back,
 * the directory groups them, and the Super Admin sets it in Admin > Chapters. One level only. Switch chapter_hubs off:
 * hidden, and the links kept. Every chapter here is made up for the test.
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { groupByHub, listChapters, parentProblem, saveChapter, setChapterParent, type Chapter } from '@/core/chapters';
import { TESTVILLE_DRAFT } from '@/test/chapterFixtures';

const W = { timeout: 8000 };
const admin = () => buildViewer('m-joseph');
const member = () => buildViewer('m-maya');
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
}
async function made(slug: string, name: string): Promise<Chapter> {
  const r = await saveChapter(admin(), null, { ...TESTVILLE_DRAFT, slug, name, area: `${name}, TS`, isOpen: true });
  if (!r.ok) throw new Error(r.errors.join(' '));
  return r.value;
}
/** Testhub with Testtown A and Testtown B under it, and Testlone on its own; all open, chapters on. */
async function hubs(extra: Record<string, boolean> = {}) {
  adminStore.replaceModules({ chapters: true, ...extra });
  const hub = await made('testhub', 'Testhub');
  const a = await made('testtowna', 'Testtown A');
  const b = await made('testtownb', 'Testtown B');
  const lone = await made('testlone', 'Testlone');
  for (const c of [a, b]) expect(await setChapterParent(admin(), c.id, hub.id)).toEqual({ ok: true, value: true });
  return { hub, a, b, lone };
}

afterEach(() => cleanup());

describe('chapter hubs: the rules', () => {
  it('lets the Super Admin set and clear a hub, one level only, and nobody else', async () => {
    const { hub, a, b, lone } = await hubs();
    const parentOf = async (id: string) => (await listChapters(member())).find((c) => c.id === id)?.parentId;
    expect(await parentOf(a.id)).toBe(hub.id);
    expect(await setChapterParent(member(), lone.id, hub.id)).toEqual({ ok: false, errors: ['Only the Super Admin can put a chapter under another.'] });
    expect(await setChapterParent(admin(), lone.id, a.id)).toEqual({ ok: false, errors: ['Testtown A is already part of another chapter. Hubs are one level: pick a chapter that isn’t under one.'] });
    expect(await setChapterParent(admin(), hub.id, lone.id)).toEqual({ ok: false, errors: ['Testhub has local chapters under it, so it can’t go under another chapter.'] });
    expect(await setChapterParent(admin(), lone.id, lone.id)).toEqual({ ok: false, errors: ['A chapter can’t be part of itself.'] });
    expect(await setChapterParent(admin(), lone.id, 'chapter-nope')).toEqual({ ok: false, errors: ['Pick a chapter from the list.'] });
    expect(await setChapterParent(admin(), b.id, null)).toEqual({ ok: true, value: true });
    expect(await parentOf(b.id)).toBeNull();
    expect(adminStore.audit().at(-1)).toMatchObject({ area: 'site', summary: 'Took the Testtown B chapter out of Testhub' });
  });

  it('groups the directory under hubs, and a hub the reader can’t see leaves its chapters standing alone', () => {
    const c = (id: string, parentId: string | null = null) => ({ id, name: id, parentId }) as Chapter;
    const list = [c('nj'), c('newark', 'nj'), c('chi'), c('elizabeth', 'nj'), c('orphan', 'hidden')];
    expect(groupByHub(list).map((g) => [g.chapter.id, g.children.map((x) => x.id)])).toEqual([
      ['nj', ['newark', 'elizabeth']], ['chi', []], ['orphan', []],
    ]);
    expect(parentProblem(list, 'chi', 'nj')).toBeNull();
    expect(parentProblem(list, 'chi', null)).toBeNull();
  });
});

describe('chapter hubs: the pages', () => {
  it('shows a hub’s local chapters above its content, and each local chapter links back', { timeout: 20000 }, async () => {
    await hubs();
    useSession.setState({ accountId: 'member' });
    renderAt('/chapters/testhub');
    const section = await screen.findByRole('region', { name: 'Local chapters' }, W);
    const list = within(section).getByRole('list', { name: 'Local chapters in Testhub' });
    expect(within(list).getAllByRole('link').map((l) => l.textContent)).toEqual(['Testtown A', 'Testtown B']);
    expect(list).toHaveTextContent('Testtown A, TS · Open · 0 members');
    cleanup();
    renderAt('/chapters/testtowna');
    expect(await screen.findByRole('link', { name: 'Part of Testhub' }, W)).toHaveAttribute('href', '/chapters/testhub');
  });

  it('groups local chapters inside their hub’s card in the directory', { timeout: 20000 }, async () => {
    await hubs();
    useSession.setState({ accountId: 'member' });
    renderAt('/chapters');
    const all = await screen.findByRole('list', { name: 'All chapters' }, W);
    const headings = within(all).getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toContain('Testhub');
    expect(headings).not.toContain('Testtown A');
    expect(within(all).getByRole('list', { name: 'Local chapters in Testhub' })).toHaveTextContent('Testtown B');
  });

  it('hides the hub section and the Part of link while chapter_hubs is off, and keeps the links', { timeout: 20000 }, async () => {
    const { hub, a } = await hubs({ chapter_hubs: false });
    useSession.setState({ accountId: 'member' });
    renderAt('/chapters/testhub');
    expect(await screen.findByRole('heading', { name: 'Testhub', level: 1 }, W)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Local chapters' })).not.toBeInTheDocument();
    cleanup();
    renderAt('/chapters/testtowna');
    expect(await screen.findByRole('heading', { name: 'Testtown A', level: 1 }, W)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Part of Testhub' })).not.toBeInTheDocument();
    expect((await listChapters(member())).find((c) => c.id === a.id)?.parentId).toBeNull();
    expect((await listChapters(admin())).find((c) => c.id === a.id)?.parentId).toBe(hub.id);
  });

  it('works for a country hub with city chapters (made-up country and cities)', { timeout: 20000 }, async () => {
    adminStore.replaceModules({ chapters: true });
    const country = await made('testlandia', 'Testlandia');
    const city = await made('testcitya', 'Testcity A');
    expect(await setChapterParent(admin(), city.id, country.id)).toEqual({ ok: true, value: true });
    expect(await setChapterParent(admin(), country.id, (await made('testlone', 'Testlone')).id)).toMatchObject({ ok: false });
    useSession.setState({ accountId: 'member' });
    renderAt('/chapters/testlandia');
    const section = await screen.findByRole('region', { name: 'Local chapters' }, W);
    expect(within(section).getByRole('link', { name: 'Testcity A' })).toHaveAttribute('href', '/chapters/testcitya');
    cleanup();
    renderAt('/chapters/testcitya');
    expect(await screen.findByRole('link', { name: 'Part of Testlandia' }, W)).toBeInTheDocument();
  });

  it('lets the Super Admin put a chapter under a hub in Admin, Chapters', { timeout: 20000 }, async () => {
    await hubs();
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=chapters');
    const panel = await screen.findByRole('region', { name: 'Chapters' }, W);
    const pick = await within(panel).findByLabelText('Part of, for Testlone', undefined, W);
    // Only hubs and lone chapters are offered: not Testtown A or B (already under a hub), not Testlone itself.
    const offered = within(pick).getAllByRole('option').map((o) => o.textContent);
    expect(offered).toContain('Testhub');
    expect(offered).not.toContain('Testtown A');
    expect(offered).not.toContain('Testlone');
    expect(within(panel).getByLabelText('Part of, for Testhub')).toBeDisabled();
    await user.selectOptions(pick, 'Testhub');
    await waitFor(() => expect(adminStore.audit().at(-1)).toMatchObject({ area: 'site', summary: 'Put the Testlone chapter under Testhub' }), W);
    expect(await within(panel).findByText('Hub for 3 chapters', undefined, W)).toBeInTheDocument();
  });
});
