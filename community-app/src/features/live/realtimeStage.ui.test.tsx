/** What a viewer and the host see when camera Live runs on Cloudflare Realtime (LIVE-004). The connection is a stand-in. */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const made = vi.hoisted(() => { vi.resetModules(); return { viewers: [] as { events: { onStream(s: unknown): void; onState(s: string, r?: string): void }; stop: () => Promise<void> }[] }; });
vi.mock('@/core/live', async (original) => ({
  ...(await original<object>()),
  LiveViewer: class { stop = vi.fn(async () => {}); constructor(_id: string, _d: unknown, public events: never) { made.viewers.push(this as never); } start() {} },
}));

import type { LiveSession } from '@/core/live';
import { HostLine, RealtimeViewer } from './RealtimeStage';

const session = { id: 's1', title: 'Table read', status: 'live', kind: 'camera', provider: 'cloudflare_realtime' } as LiveSession;
const play = vi.fn<() => Promise<void>>();
beforeEach(() => { made.viewers.length = 0; play.mockReset(); play.mockResolvedValue(); HTMLMediaElement.prototype.play = play; });
const video = () => screen.getByLabelText<HTMLVideoElement>(/Table read/);

describe('RealtimeViewer', () => {
  it('starts silent with a button when the browser wants a tap first (iPhone), and the tap brings the sound', async () => {
    render(<RealtimeViewer session={session} />);
    expect(screen.getByRole('status')).toHaveTextContent('Connecting…');
    play.mockRejectedValueOnce(new DOMException('tap first', 'NotAllowedError'));
    await act(async () => { made.viewers[0]!.events.onStream({}); made.viewers[0]!.events.onState('playing'); });
    expect(video().muted).toBe(true);
    await userEvent.click(await screen.findByRole('button', { name: 'Tap for sound' }));
    expect(video().muted).toBe(false);
    expect(screen.queryByRole('button', { name: 'Tap for sound' })).toBeNull();
    expect(play).toHaveBeenCalledTimes(3);
  });

  it('no button when the sound plays by itself', async () => {
    render(<RealtimeViewer session={session} />);
    await act(async () => { made.viewers[0]!.events.onStream({}); made.viewers[0]!.events.onState('playing'); });
    expect(screen.queryByRole('button', { name: 'Tap for sound' })).toBeNull();
  });

  it('says plainly why there is no picture, and leaves when the page closes', async () => {
    const { unmount } = render(<RealtimeViewer session={session} />);
    const says = async (state: string, words: RegExp) => { await act(async () => { made.viewers[0]!.events.onState(state); }); expect(screen.getByRole('status')).toHaveTextContent(words); };
    await says('waiting', /camera isn’t on yet/);
    await says('full', /get in automatically when there’s room/);
    expect(screen.getByText('Live is full')).toBeInTheDocument();
    await says('capped', /used up/);
    await says('ended', /can’t watch this session/);
    unmount();
    expect(made.viewers[0]!.stop).toHaveBeenCalledOnce();
  });
});

describe('HostLine', () => {
  const status = { viewers: 1, viewerLimit: 100, nearLimit: false, liveAtCap: false, liveGb: 10, liveCap: 400 };
  it('counts who is watching and warns when the month’s video runs low', () => {
    const { rerender } = render(<HostLine status={status} reconnecting={false} />);
    expect(screen.getByRole('status')).toHaveTextContent('1 person watching. Room for 100.');
    rerender(<HostLine status={{ ...status, viewers: 12, nearLimit: true, liveGb: 325.4 }} reconnecting={false} />);
    expect(screen.getByRole('status')).toHaveTextContent('12 people watching. Room for 100.This month’s Live video is running low: 325 of 400 GB used.');
    rerender(<HostLine status={{ ...status, nearLimit: true, liveAtCap: true }} reconnecting />);
    expect(screen.getByRole('status')).toHaveTextContent('Your connection dropped. Reconnecting…This month’s Live video is used up. People watching can stay, but nobody new can join.');
  });
});
