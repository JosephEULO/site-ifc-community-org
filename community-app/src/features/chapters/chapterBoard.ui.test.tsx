/**
 * Chapter vs chapter on a challenge (switch chapter_challenges_vs, off to start): the leaderboard by chapter shows chapter
 * names and counts, and only the names entrants chose to show. The preview doesn't compute it (the data service does),
 * so the board call is stubbed here with made-up chapters; the rules are tested in chapter-part-f.test.mjs.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminStore } from '@/core/api/adminStore';
import type { Challenge } from '@/core/challenges';
import { ChapterBoard } from './ChapterBoard';

vi.mock('@/core/chapters', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/core/chapters')>()),
  getChapterBoard: async () => [
    { chapterId: 'a', chapterName: 'Testburg', chapterSlug: 'testburg', entries: 3, shownNames: ['Ana Testperson'] },
    { chapterId: 'b', chapterName: 'Testville', chapterSlug: 'testville', entries: 1, shownNames: [] },
  ],
}));

const challenge = { id: 'ch-1', interChapter: true } as Challenge;
const show = (c: Challenge) => render(<QueryClientProvider client={new QueryClient()}><ChapterBoard challenge={c} /></QueryClientProvider>);
afterEach(() => cleanup());

describe('chapter leaderboard', () => {
  it('shows chapters and counts, and only the names entrants chose to show', async () => {
    adminStore.replaceModules({ chapters: true, challenges: true, chapter_challenges_vs: true });
    show(challenge);
    const board = await screen.findByRole('list', { name: 'Chapter leaderboard' });
    expect(board).toHaveTextContent('Testburg3 entriesAna Testperson');
    expect(board).toHaveTextContent('Testville1 entry');
  });

  it('isn’t there while the switch is off, or for a challenge that isn’t inter-chapter', () => {
    adminStore.replaceModules({ chapters: true, challenges: true });
    show(challenge);
    expect(screen.queryByRole('region', { name: 'Chapter leaderboard' })).not.toBeInTheDocument();
    cleanup();
    adminStore.replaceModules({ chapters: true, challenges: true, chapter_challenges_vs: true });
    show({ ...challenge, interChapter: false });
    expect(screen.queryByRole('region', { name: 'Chapter leaderboard' })).not.toBeInTheDocument();
  });
});
