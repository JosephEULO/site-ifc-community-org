/**
 * Milestone 4 on screen: the "Not connected yet: Cloudflare Stream" labels, private pictures through
 * signed links, the Stream player stand-in, and the player preview before posting a video link.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { useSession } from '@/core/auth/session';
import type { PostMedia } from '@/core/types';
import { PostMediaView } from '@/features/feed/PostMedia';
import { richEditor } from '@/test/richText';

async function openComposer(accountId: string) {
  useSession.setState({ accountId });
  const user = userEvent.setup();
  const router = createMemoryRouter(routes, { initialEntries: ['/'] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  await user.click(await screen.findByRole('button', { name: /share a clip/i }));
  return { user, dialog: await screen.findByRole('dialog') };
}

const still = { from: '#111', to: '#000', alt: 'Placeholder' };

describe('the composer', () => {
  it('tells the Super Admin that video uploads aren’t connected to Cloudflare Stream yet', async () => {
    const { dialog } = await openComposer('admin');
    expect(within(dialog).getByText('Not connected yet: Cloudflare Stream')).toBeInTheDocument();
    expect(within(dialog).getByText(/one video \(500 MB\)/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Choose files to share')).toHaveAttribute('accept', expect.stringContaining('video/mp4'));
  });

  it('members get images only, 10 MB each, and are pointed to links for video and audio', async () => {
    const { dialog } = await openComposer('member');
    expect(within(dialog).queryByText('Not connected yet: Cloudflare Stream')).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Up to 4 images, 10 MB each/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Paste a YouTube, Vimeo/)).toBeInTheDocument();
    const accept = within(dialog).getByLabelText('Choose files to share').getAttribute('accept')!;
    expect(accept).toContain('image/avif');
    expect(accept).not.toMatch(/video|audio/);
  });

  it('moderators get images only too, and a video file they pick anyway is turned away with the link hint (Joey, Nov 27)', async () => {
    const { dialog } = await openComposer('moderator');
    expect(within(dialog).queryByText('Not connected yet: Cloudflare Stream')).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/one video \(500 MB\)/)).not.toBeInTheDocument();
    const input = within(dialog).getByLabelText('Choose files to share');
    expect(input.getAttribute('accept')).not.toMatch(/video/);
    // Past the file picker's filter (a drag and drop, or a browser that ignores accept): still refused.
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(input, new File([new Uint8Array(4096)], 'reel.mp4', { type: 'video/mp4' }));
    expect(await within(dialog).findByText(/reel\.mp4 can’t be uploaded: video is shared as a link/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('the Super Admin can still pick a video file', async () => {
    const { dialog } = await openComposer('admin');
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(within(dialog).getByLabelText('Choose files to share'), new File([new Uint8Array(4096)], 'reel.mp4', { type: 'video/mp4' }));
    expect(within(dialog).queryByText(/can’t be uploaded/)).not.toBeInTheDocument();
    expect(await within(dialog).findByRole('progressbar', { name: /uploading reel\.mp4/i })).toBeInTheDocument();
  });

  it('the writing area is a lighter, taller box than the card around it (Joey, Nov 27)', async () => {
    const { dialog } = await openComposer('member');
    const box = within(dialog).getByTestId('composer-body');
    expect(box).toHaveClass('bg-field', 'border-field-line');
    await waitFor(() => expect(box.querySelector('.rich-editor')).not.toBeNull());
    expect((box.querySelector('.rich-editor') as HTMLElement).style.getPropertyValue('--rich-min-height')).toBe('13rem');
  });

  it('shows the real player as a preview before a video link is posted', async () => {
    const { user, dialog } = await openComposer('member');
    await richEditor('What are you working on?', dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Add a video or audio link' }));
    await user.type(within(dialog).getByLabelText('Video or audio link'), 'https://vimeo.com/76979871');
    await user.click(within(dialog).getByRole('button', { name: 'Add player' }));
    await within(dialog).findByText('Vimeo video', {}, { timeout: 3000 });
    const preview = within(dialog).getByRole('button', { name: /^Preview/ });
    expect(preview).toHaveAttribute('aria-expanded', 'false');
    expect(dialog.querySelector('iframe')).toBeNull(); // nothing loads until asked
    await user.click(preview);
    expect(within(dialog).getByRole('button', { name: /^Hide preview/ })).toHaveAttribute('aria-expanded', 'true');
    expect(dialog.querySelector('iframe')?.getAttribute('src')).toBe('https://player.vimeo.com/video/76979871');
  });
});

describe('pictures and videos on posts', () => {
  it('shows a private picture through its signed link, with its description', async () => {
    const media: PostMedia = { kind: 'images', items: [{ still, path: 'user-1/abcdefgh12.webp', alt: 'The set at night' }] };
    render(<PostMediaView media={media} />);
    // The mock backend's "signed link" is the path itself; Supabase signs a real one.
    await waitFor(() => expect(screen.getByRole('img', { name: 'The set at night' }).tagName).toBe('IMG'));
    const img = screen.getByRole('img', { name: 'The set at night' });
    expect(img).toHaveAttribute('src', 'user-1/abcdefgh12.webp');
    expect(img.closest('picture')).toBeNull(); // WebP only: no AVIF copy since 2026-11-14
  });

  it('a Stream video loads nothing until Play, and says when Stream isn’t connected', async () => {
    const user = userEvent.setup();
    const media: PostMedia = { kind: 'video', still, durationSec: 60, captions: false, alt: 'Rough Cuts recap', streamUid: 'f'.repeat(32) };
    const { container } = render(<PostMediaView media={media} />);
    expect(screen.getByText('Not connected yet: Cloudflare Stream')).toBeInTheDocument();
    expect(container.querySelector('video, iframe')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Play video: Rough Cuts recap' }));
    expect(await screen.findByRole('status')).toHaveTextContent('plays once Cloudflare Stream is connected');
    const results = await axe.run(container, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] }, rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});
