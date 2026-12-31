/** Filling in a reel's title and length after its link is pasted (video_autofill, REEL-002), in the real reel form. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { adminStore } from '@/core/api/adminStore';
import { portfolioSections } from '@/core/taxonomy';
import type { PortfolioEntry } from '@/core/types';
import type { VideoLookup } from '@/core/api/videoLookup';
import { PortfolioSectionEditor } from './PortfolioEditor';

const lookUp = vi.hoisted(() => vi.fn<(url: string) => Promise<VideoLookup>>());
vi.mock('@/core/api', async (original) => ({ ...(await original<object>()), lookUpVideo: lookUp }));

const YT = 'https://youtu.be/abcDEF12345';
const VM = 'https://vimeo.com/123456789';
const section = portfolioSections.find((s) => s.id === 'demo-reel')!;

function Form({ values = {} }: { values?: Record<string, string> }) {
  const [entries, setEntries] = useState<PortfolioEntry[]>([{ id: 'r1', values }]);
  return <PortfolioSectionEditor section={section} entries={entries} onChange={setEntries} />;
}
const open = (values?: Record<string, string>) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Form values={values} /></MemoryRouter></QueryClientProvider>);
const box = (name: RegExp) => screen.getByRole<HTMLInputElement>('textbox', { name });
const link = () => box(/^Video link/);
const title = () => box(/^Title/);
const length = () => box(/^Length/);
const paste = (url: string) => fireEvent.change(link(), { target: { value: url } });
const W = { timeout: 3000 };

describe('a reel fills itself in', () => {
  beforeEach(() => { adminStore.setModule('video_autofill', true); lookUp.mockReset(); });
  afterEach(() => adminStore.setModule('video_autofill', false));

  it('does nothing while the switch is off', async () => {
    adminStore.setModule('video_autofill', false);
    open();
    paste(VM);
    await act(() => new Promise((r) => setTimeout(r, 600)));
    expect(lookUp).not.toHaveBeenCalled();
    expect(title()).toHaveValue('');
  });

  it('fills title and length from Vimeo, and the member can change both', async () => {
    lookUp.mockResolvedValue({ found: true, title: 'Night reel', seconds: 95 });
    open();
    paste(`${VM}?share=copy`);
    expect(screen.getByRole('status')).toHaveTextContent('Looking up');
    await waitFor(() => expect(title()).toHaveValue('Night reel'), W);
    expect(length()).toHaveValue('1:35');
    expect(lookUp).toHaveBeenCalledExactlyOnceWith(VM); // the video's own address, nothing else of the link
    expect(screen.getByRole('status')).toHaveTextContent('Title and length filled in from Vimeo');
    await userEvent.type(title(), ', cut 2');
    expect(title()).toHaveValue('Night reel, cut 2');
    expect(screen.queryByRole('button', { name: /^Use these/ })).not.toBeInTheDocument();
  });

  it('takes a YouTube length from its player, and only from YouTube', async () => {
    lookUp.mockResolvedValue({ found: true, title: 'Demo reel', seconds: null });
    open();
    paste(YT);
    const player = await screen.findByTitle<HTMLIFrameElement>(/^Video preview/, undefined, W);
    expect(player.src).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/abcDEF12345\?enablejsapi=1&origin=/);
    expect(title()).toHaveValue('Demo reel');
    expect(screen.getByRole('status')).toHaveTextContent('Press play below');
    const say = (origin: string, duration: number) => act(async () => { window.dispatchEvent(new MessageEvent('message', { origin, source: player.contentWindow, data: JSON.stringify({ event: 'infoDelivery', info: { duration } }) })); });
    await say('https://elsewhere.example', 999);
    await say('https://www.youtube-nocookie.com', 0);
    expect(length()).toHaveValue('');
    await say('https://www.youtube-nocookie.com', 65.4);
    expect(length()).toHaveValue('1:05');
    expect(screen.getByRole('status')).toHaveTextContent('Title and length filled in from YouTube');
  });

  it('never replaces what the member typed, but offers the site’s words', async () => {
    lookUp.mockResolvedValue({ found: true, title: 'upload_final_v7', seconds: 95 });
    open({ title: 'My drama reel' });
    paste(VM);
    await waitFor(() => expect(length()).toHaveValue('1:35'), W);
    expect(title()).toHaveValue('My drama reel');
    expect(screen.getByText(/“upload_final_v7”/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Use these/ }));
    expect(title()).toHaveValue('upload_final_v7');
    expect(length()).toHaveValue('1:35');
  });

  it('a new link replaces what the last one filled in, and a hidden video clears it and says why', async () => {
    lookUp.mockResolvedValueOnce({ found: true, title: 'First', seconds: 60 }).mockResolvedValueOnce({ found: true, title: 'Second', seconds: 61 }).mockResolvedValueOnce({ found: false, reason: 'hidden' });
    open();
    paste(VM);
    await waitFor(() => expect(title()).toHaveValue('First'), W);
    paste('https://vimeo.com/222222222');
    await waitFor(() => expect(title()).toHaveValue('Second'), W);
    expect(length()).toHaveValue('1:01');
    paste('https://vimeo.com/333333333');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('may be private'), W);
    expect(title()).toHaveValue('');
    expect(length()).toHaveValue('');
  });

  it('ignores a slow answer for a link that has since changed', async () => {
    let late!: (v: VideoLookup) => void;
    lookUp.mockImplementationOnce(() => new Promise((r) => { late = r; })).mockResolvedValueOnce({ found: true, title: 'Right one', seconds: 60 });
    open();
    paste(VM);
    await waitFor(() => expect(lookUp).toHaveBeenCalledTimes(1), W);
    paste('https://vimeo.com/222222222');
    await waitFor(() => expect(title()).toHaveValue('Right one'), W);
    await act(async () => late({ found: true, title: 'Wrong one', seconds: 5 }));
    expect(title()).toHaveValue('Right one');
  });

  it('leaves a reel that was already there alone, and says so when nothing can be looked up', async () => {
    lookUp.mockRejectedValue(new Error('offline'));
    open({ video: VM, title: 'Kept', length: '9:99' });
    await act(() => new Promise((r) => setTimeout(r, 600)));
    expect(lookUp).not.toHaveBeenCalled();
    paste('https://vimeo.com/222222222');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('couldn’t look this video up'), W);
    expect(title()).toHaveValue('Kept');
    expect(length()).toHaveValue('9:99');
  });
});
