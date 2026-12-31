/**
 * The banner on a chapter's page (COVER-001; owner, Dec 31, 2026: taller chapter banners): artwork gets a frame of its
 * own shape, 3 to 1, on the chapter's page, on the guest page and in the Change cover preview, with a line on the best
 * size. A chapter with no picture keeps the shorter frame. e2e/chapter-cover.spec.ts measures it in a real browser.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { openDemoChapters, setChapterCover } from '@/core/chapters';
import { addTestville, TESTVILLE_NAME, TESTVILLE_SLUG } from '@/test/chapterFixtures';
import { ChapterCover } from './ChapterCover';

const W = { timeout: 8000 };
const PIC = { src: 'https://example.test/testville-banner.webp', focusX: 50, focusY: 0, zoom: 1 };
const ADVICE = /^Best size: 2400 × 800 pixels, three times as wide as it is tall\./;

async function openPage(account: string, withPicture: boolean) {
  const c = await addTestville();
  adminStore.replaceModules({ chapters: true });
  openDemoChapters();
  if (withPicture) expect((await setChapterCover(buildViewer('m-joseph'), c.id, PIC)).ok).toBe(true);
  useSession.setState({ accountId: account });
  const router = createMemoryRouter(routes, { initialEntries: [`/chapters/${TESTVILLE_SLUG}`] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  await screen.findByRole('heading', { name: TESTVILLE_NAME, level: 1 }, W);
}

describe('chapter banner', () => {
  it('takes the artwork’s own shape, and the shorter frame while there is no picture', () => {
    const base = { from: '#111111', to: '#222222', alt: 'Banner' };
    const { rerender } = render(<ChapterCover still={{ ...base, src: PIC.src }} />);
    const frame = () => screen.getByRole('img', { name: 'Banner' }).parentElement!;
    expect(frame()).toHaveClass('aspect-[3/1]', 'w-full');
    expect(frame()).not.toHaveClass('h-44');
    rerender(<ChapterCover still={base} className="ifc-hero-placeholder" />);
    expect(frame()).toHaveClass('h-44', 'sm:h-64', 'ifc-hero-placeholder');
    expect(frame()).not.toHaveClass('aspect-[3/1]');
  });

  it('shows on the chapter’s page to a member', { timeout: 20000 }, async () => {
    await openPage('member', true);
    const picture = document.querySelector(`#main img[src="${PIC.src}"]`)!;
    expect(picture.closest('.overflow-hidden')).toHaveClass('aspect-[3/1]');
    expect(screen.queryByRole('button', { name: /^Change cover/ })).not.toBeInTheDocument();
  });

  it('previews the same shape in Change cover, and says the best size; Change picture doesn’t', { timeout: 20000 }, async () => {
    await openPage('admin', true);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Change cover/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Change banner' });
    expect(within(dialog).getByText(ADVICE)).toBeInTheDocument();
    expect(dialog.querySelector(`img[src="${PIC.src}"]`)!.parentElement).toHaveClass('aspect-[3/1]');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: /^Change picture/ }));
    const picture = await screen.findByRole('dialog', { name: 'Change picture' });
    expect(within(picture).queryByText(ADVICE)).not.toBeInTheDocument();
  });
});
