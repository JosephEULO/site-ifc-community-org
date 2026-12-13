/**
 * Chapter hubs (owner, Dec 13, 2026): chapters nest as a tree up to 4 levels (country, state, city, neighbourhood). A
 * chapter's page lists the chapters directly under it, each with how many are under that one; a chapter under others
 * shows "Part of London › United Kingdom"; the directory shows the tree; the Super Admin sets it in Admin > Chapters.
 * No cycles, no deeper than 4, a chapter with chapters under it isn't removed. Switch chapter_hubs off: hidden, and the
 * links kept. Every chapter here is made up for the test.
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
import {
  ancestorsOf, chapterPath, chapterTree, depthOf, heightOf, listChapters, parentProblem, removeChapter, saveChapter, setChapterParent, type Chapter,
} from '@/core/chapters';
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
const under = async (child: Chapter, parent: Chapter) => expect(await setChapterParent(admin(), child.id, parent.id)).toEqual({ ok: true, value: true });
/** Testlandia > Testcity > Testquarter, a second city under Testlandia, and Testlone on its own; all open, chapters on. */
async function tree(extra: Record<string, boolean> = {}) {
  adminStore.replaceModules({ chapters: true, ...extra });
  const land = await made('testlandia', 'Testlandia');
  const city = await made('testcity', 'Testcity');
  const quarter = await made('testquarter', 'Testquarter');
  const city2 = await made('testcitytwo', 'Testcity Two');
  const lone = await made('testlone', 'Testlone');
  await under(city, land);
  await under(quarter, city);
  await under(city2, land);
  return { land, city, quarter, city2, lone };
}
const parentOf = async (id: string) => (await listChapters(member())).find((c) => c.id === id)?.parentId;

afterEach(() => cleanup());

describe('chapter hubs: the rules', () => {
  it('the tree helpers: ancestors, depth, height, path, tree', () => {
    const c = (id: string, parentId: string | null = null) => ({ id, name: id, parentId }) as Chapter;
    const list = [c('uk'), c('london', 'uk'), c('chi'), c('east', 'london'), c('orphan', 'hidden')];
    expect(ancestorsOf(list, list[3]!).map((x) => x.id)).toEqual(['london', 'uk']);
    expect([depthOf(list, 'east'), heightOf(list, 'uk'), heightOf(list, 'east')]).toEqual([3, 3, 1]);
    expect(chapterPath(list, list[3]!)).toBe('uk › london › east');
    const shape = (n: ReturnType<typeof chapterTree>): unknown => n.map((x) => [x.chapter.id, shape(x.children)]);
    expect(shape(chapterTree(list))).toEqual([['uk', [['london', [['east', []]]]]], ['chi', []], ['orphan', []]]);
  });

  it('a 3-level chain; the Super Admin only; cycles and the depth cap refused; a move takes the subtree', async () => {
    const { land, city, quarter, lone } = await tree();
    expect([await parentOf(city.id), await parentOf(quarter.id)]).toEqual([land.id, city.id]);
    expect(await setChapterParent(member(), lone.id, land.id)).toEqual({ ok: false, errors: ['Only the Super Admin can put a chapter under another.'] });
    const cycle = { ok: false, errors: ['A chapter can’t go under itself or under a chapter that is part of it.'] };
    expect(await setChapterParent(admin(), land.id, land.id)).toEqual(cycle);
    expect(await setChapterParent(admin(), land.id, quarter.id)).toEqual(cycle);
    expect(await setChapterParent(admin(), lone.id, 'chapter-nope')).toEqual({ ok: false, errors: ['Pick a chapter from the list.'] });
    // Level 4 is fine; a fifth level is refused, counting what moves with the chapter.
    await under(lone, quarter);
    const deep = await made('testdeep', 'Testdeep');
    expect(await setChapterParent(admin(), deep.id, lone.id)).toEqual({ ok: false,
      errors: ['That would make the chapters more than 4 levels deep. Pick a chapter higher up, or move some of Testdeep’s chapters first.'] });
    const top = await made('testtop', 'Testtop');
    expect(parentProblem(await listChapters(admin()), city.id, top.id)).toBeNull();
    // Moving Testcity takes Testquarter with it.
    expect(await setChapterParent(admin(), lone.id, null)).toEqual({ ok: true, value: true });
    await under(city, top);
    expect([await parentOf(city.id), await parentOf(quarter.id)]).toEqual([top.id, city.id]);
    expect(adminStore.audit().at(-1)).toMatchObject({ area: 'site', summary: 'Put the Testcity chapter under Testtop' });
  });

  it('won’t remove a chapter while chapters are under it', async () => {
    const { city, quarter } = await tree();
    expect(await removeChapter(admin(), city.id)).toEqual({ ok: false, errors: ['Testcity has local chapters under it. Move or archive them first.'] });
    expect(await removeChapter(admin(), quarter.id)).toEqual({ ok: true, value: true });
    expect(await removeChapter(admin(), city.id)).toEqual({ ok: true, value: true });
  });
});

describe('chapter hubs: the pages', () => {
  it('lists the chapters directly under one, each with its own count, and a breadcrumb back up', { timeout: 20000 }, async () => {
    await tree();
    useSession.setState({ accountId: 'member' });
    renderAt('/chapters/testlandia');
    const section = await screen.findByRole('region', { name: 'Local chapters' }, W);
    const list = within(section).getByRole('list', { name: 'Local chapters in Testlandia' });
    expect(within(list).getAllByRole('link').map((l) => l.textContent)).toEqual(['Testcity', 'Testcity Two']);
    expect(list).toHaveTextContent('Testcity, TS · Open · 0 members · 1 local chapter');
    cleanup();
    renderAt('/chapters/testquarter');
    const trail = await screen.findByRole('navigation', { name: 'Where this chapter sits' }, W);
    expect(trail).toHaveTextContent('Part of Testcity › Testlandia');
    expect(within(trail).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/chapters/testcity', '/chapters/testlandia']);
  });

  it('shows the tree in the directory, inside the top-level chapter’s card', { timeout: 20000 }, async () => {
    await tree();
    useSession.setState({ accountId: 'member' });
    renderAt('/chapters');
    const all = await screen.findByRole('list', { name: 'All chapters' }, W);
    const headings = within(all).getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(expect.arrayContaining(['Testlandia', 'Testlone']));
    expect(headings).not.toContain('Testcity');
    const land = within(all).getByRole('list', { name: 'Local chapters in Testlandia' });
    expect(within(land).getByRole('list', { name: 'Local chapters in Testcity' })).toHaveTextContent('Testquarter');
  });

  it('hides the lists and the breadcrumb while chapter_hubs is off, and keeps the links', { timeout: 20000 }, async () => {
    const { city, quarter } = await tree({ chapter_hubs: false });
    useSession.setState({ accountId: 'member' });
    renderAt('/chapters/testcity');
    expect(await screen.findByRole('heading', { name: 'Testcity', level: 1 }, W)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Local chapters' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Where this chapter sits' })).not.toBeInTheDocument();
    expect(await parentOf(quarter.id)).toBeNull();
    expect((await listChapters(admin())).find((c) => c.id === quarter.id)?.parentId).toBe(city.id);
  });

  it('lets the Super Admin pick a parent in Admin, Chapters, with full paths and no invalid choices', { timeout: 20000 }, async () => {
    await tree();
    useSession.setState({ accountId: 'admin' });
    const user = userEvent.setup();
    renderAt('/admin?tab=chapters');
    const panel = await screen.findByRole('region', { name: 'Chapters' }, W);
    const forCity = await within(panel).findByLabelText('Part of, for Testcity', undefined, W);
    const offered = within(forCity).getAllByRole('option').map((o) => o.textContent);
    expect(offered).toContain('Testlandia › Testcity Two');
    expect(offered).not.toContain('Testlandia › Testcity › Testquarter'); // its own chapter: a cycle
    expect(offered).not.toContain('Testcity');
    const forLone = within(panel).getByLabelText('Part of, for Testlone');
    await user.selectOptions(forLone, 'Testlandia › Testcity › Testquarter');
    await waitFor(() => expect(adminStore.audit().at(-1)).toMatchObject({ area: 'site', summary: 'Put the Testlone chapter under Testquarter' }), W);
    expect(await within(panel).findByText('Part of Testlandia › Testcity › Testquarter', undefined, W)).toBeInTheDocument();
  });
});
