/**
 * The Chapter Space card on a chapter's page (CHSPACE-001): "coming soon" only while the chapter has no Space. Once it
 * has one, a reader who can't open it is told it is for its members, and nothing about the Space or who is in it.
 * On Testville, a made-up chapter linked to the preview's private Room.
 */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer } from '@/core/api/mockApi';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { draftOf, listChapters, openDemoChapters, saveChapter } from '@/core/chapters';
import { TESTVILLE_SLUG, addTestville } from '@/test/chapterFixtures';
import en from '@/locales/en/chapters.json';
import es from '@/locales/es/chapters.json';
import fr from '@/locales/fr/chapters.json';
import pt from '@/locales/pt/chapters.json';

const W = { timeout: 8000 };
const admin = () => buildViewer('m-joseph');
async function setUp(spaceId: string | null) {
  await addTestville();
  openDemoChapters(true);
  const c = (await listChapters(admin())).find((x) => x.slug === TESTVILLE_SLUG)!;
  expect((await saveChapter(admin(), c.id, { ...draftOf(c), spaceId, guestPreview: true })).ok).toBe(true);
  adminStore.replaceModules({ chapters: true, guest_preview: true });
}
async function spaceCard(accountId: 'visitor' | 'member' | 'admin') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [`/chapters/${TESTVILLE_SLUG}`] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return within((await screen.findByRole('heading', { name: en.spaceTitle }, W)).closest('section')!);
}
afterEach(() => cleanup());

describe('the Chapter Space card', () => {
  it('says "coming soon" while the chapter has no Space', { timeout: 20000 }, async () => {
    await setUp(null);
    const card = await spaceCard('visitor');
    expect(card.getByText(en.noSpace)).toBeInTheDocument();
  });

  for (const accountId of ['visitor', 'member'] as const) {
    it(`tells a ${accountId} who can't open the chapter's Space that it is for its members, and no more`, { timeout: 20000 }, async () => {
      await setUp('space-ocean-city');
      const card = await spaceCard(accountId);
      expect(await card.findByText(en.spaceForMembers, undefined, W)).toBeInTheDocument();
      expect(card.queryByText(en.noSpace)).not.toBeInTheDocument();
      expect(card.queryByRole('link')).not.toBeInTheDocument();
      expect(screen.queryByText(/Shore Shorts/)).not.toBeInTheDocument();
    });
  }

  it('links to the Space for someone who can open it', { timeout: 20000 }, async () => {
    await setUp('space-ocean-city');
    const card = await spaceCard('admin');
    await waitFor(() => expect(card.getByRole('link', { name: 'Go to Shore Shorts Production' })).toHaveAttribute('href', '/spaces/shore-shorts'), W);
    expect(card.queryByText(en.spaceForMembers)).not.toBeInTheDocument();
  });

  it('has its own words in all four languages', () => {
    const words = [en, es, fr, pt].map((l) => l.spaceForMembers);
    expect(new Set(words).size).toBe(4);
    for (const l of [en, es, fr, pt]) expect(l.spaceForMembers).not.toBe(l.noSpace);
  });
});
