/**
 * More Live providers, in-page players and Meetings (Joey, 2026-11-14), on the demo backend. The SDK loaders are fakes:
 * nothing is loaded, streamed or opened.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/app/router';
import { buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { resetDemoLive, saveLiveSettings, scheduleMeeting } from '@/core/live';

const hlsLoads = vi.hoisted(() => ({ sources: [] as string[] }));
vi.mock('@/core/live/sdkLoaders', () => ({
  loadAgora: null,
  loadZoomVideo: null,
  loadZoomMeeting: null,
  loadHls: async () => class { static isSupported() { return true; } loadSource(u: string) { hlsLoads.sources.push(u); } attachMedia() {} destroy() {} },
}));

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

function renderAt(path: string, accountId = 'member') {
  useSession.setState({ accountId });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}
const W = { timeout: 5000 };
const admin = () => buildViewer('m-joseph');

beforeEach(() => { resetDemoLive(); hlsLoads.sources = []; });

describe('Admin, Live: more providers and Meetings', () => {
  it('lists Cloudflare Stream (default), Cloudflare Realtime, Agora, Zoom and Other, and switches Meetings on with a cap', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/admin?tab=live', 'admin');
    const provider = await screen.findByLabelText(/Camera provider/, undefined, W);
    expect(within(provider).getAllByRole('option').map((o) => o.textContent)).toEqual(['Cloudflare Stream Live (default)', 'Cloudflare Realtime (free up to the monthly limit)', 'Agora', 'Zoom (Video SDK)', 'Other: hosts paste any https link']);
    await user.selectOptions(provider, 'other');
    expect(screen.getByText(/the page never frames a site it doesn’t know/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Meetings are on' })).not.toBeChecked();
    const cap = screen.getByLabelText(/Most people in one meeting/);
    expect(cap).toHaveValue(10);
    await user.click(screen.getByRole('checkbox', { name: 'Meetings are on' }));
    expect(cap).toHaveAttribute('max', '200');
    await user.clear(screen.getByLabelText(/Most people in one meeting/));
    await user.type(screen.getByLabelText(/Most people in one meeting/), '12');
    await user.click(screen.getByRole('checkbox', { name: 'Camera Live is on' }));
    await user.click(screen.getByRole('button', { name: 'Save Live settings' }));
    expect(await screen.findByText('Camera Live is on, using Other: hosts paste any https link.', undefined, W)).toBeInTheDocument();
  });

  it('API keys has a Zoom group with the four rows; the Meeting SDK ones are optional', async () => {
    renderAt('/admin?tab=keys', 'admin');
    const group = await screen.findByRole('region', { name: 'Zoom' }, W);
    for (const name of ['ZOOM_VIDEO_SDK_KEY', 'ZOOM_VIDEO_SDK_SECRET', 'ZOOM_MEETING_SDK_KEY', 'ZOOM_MEETING_SDK_SECRET']) {
      expect(within(group).getByRole('form', { name: new RegExp(name) })).toBeInTheDocument();
    }
    expect(within(group).getByText('Zoom can only be checked for the values’ shape.')).toBeInTheDocument();
  });
});

describe('the camera while its provider isn’t connected (LIVE-003)', () => {
  it('Go live shows it switched off, says why in plain words and points to the link', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    renderAt('/spaces/crew-call', 'admin');
    await user.click(await screen.findByRole('button', { name: 'Go live' }, W));
    const dialog = await screen.findByRole('dialog', { name: /Go live in Crew Call/ }, W);
    expect(await within(dialog).findByText(/Going live from your camera isn’t set up yet\. Choose “A stream or meeting link” instead\./, undefined, W)).toBeInTheDocument();
    expect(within(dialog).getByRole('radio', { name: /From my camera/ })).toBeDisabled();
    expect(within(dialog).getByRole('radio', { name: 'A stream or meeting link' })).toBeChecked();
    expect(within(dialog).getByLabelText(/^Link/)).toBeEnabled();
  });
});

describe('the Other provider: any https link', () => {
  it('an HLS link plays here; an unknown site gets “Join live” with the reason it isn’t framed', { timeout: 20000 }, async () => {
    await saveLiveSettings(admin(), { cameraProvider: 'other', cameraOn: true });
    const user = userEvent.setup();
    renderAt('/spaces/crew-call', 'admin');
    await user.click(await screen.findByRole('button', { name: 'Go live' }, W));
    const dialog = await screen.findByRole('dialog', { name: /Go live in Crew Call/ }, W);
    expect(within(dialog).queryByRole('radio', { name: /From my camera/ })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('radio', { name: /Another link/ }));
    await user.type(within(dialog).getByLabelText(/^Link/), 'https://cdn.example.com/live/index.m3u8');
    await waitFor(() => expect(within(dialog).getByText(/A live stream \(HLS\): plays here/)).toBeInTheDocument(), W);
    await user.type(within(dialog).getByLabelText('Title'), 'Our own stream');
    await user.click(within(dialog).getByRole('button', { name: 'Go live' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Our own stream' }, W)).toBeInTheDocument();
    expect(screen.getByLabelText('Live: Our own stream').tagName).toBe('VIDEO');
    await waitFor(() => expect(hlsLoads.sources).toEqual(['https://cdn.example.com/live/index.m3u8']), W);
  });

  it('refuses links that aren’t https, and shows a Join card for sites it doesn’t know', { timeout: 20000 }, async () => {
    await saveLiveSettings(admin(), { cameraProvider: 'other', cameraOn: true });
    const user = userEvent.setup();
    renderAt('/spaces/crew-call', 'admin');
    await user.click(await screen.findByRole('button', { name: 'Go live' }, W));
    const dialog = await screen.findByRole('dialog', undefined, W);
    await user.click(within(dialog).getByRole('radio', { name: /Another link/ }));
    await user.type(within(dialog).getByLabelText(/^Link/), 'javascript:alert(1)');
    expect(await within(dialog).findByText('Use a full https link, like https://example.com/live.', undefined, W)).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Title'), 'Elsewhere');
    await user.click(within(dialog).getByRole('button', { name: 'Go live' }));
    expect(await within(dialog).findByText('Paste an https link to the stream or meeting.', undefined, W)).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText(/^Link/));
    await user.type(within(dialog).getByLabelText(/^Link/), 'https://restream.example.tv/room/42');
    await waitFor(() => expect(within(dialog).getByText(/Sites the community doesn’t know aren’t shown inside the page/)).toBeInTheDocument(), W);
    await user.click(within(dialog).getByRole('button', { name: 'Go live' }));
    const join = await screen.findByRole('link', { name: /Join live/ }, W);
    expect(join).toHaveAttribute('href', 'https://restream.example.tv/room/42');
    expect(join).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText(/a framed page from an unknown site could pass itself off as the Collective/)).toBeInTheDocument();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('a Zoom meeting link keeps “Join live” and says why it doesn’t play here yet', async () => {
    const user = userEvent.setup();
    renderAt('/spaces/crew-call', 'admin');
    await user.click(await screen.findByRole('button', { name: 'Go live' }, W));
    const dialog = await screen.findByRole('dialog', undefined, W);
    await user.type(within(dialog).getByLabelText(/^Link/), 'https://us02web.zoom.us/j/12345678901?pwd=abc');
    await user.type(within(dialog).getByLabelText('Title'), 'Zoom crew sync');
    await waitFor(() => expect(within(dialog).getByLabelText('Title')).toHaveValue('Zoom crew sync'), W);
    await user.click(within(dialog).getByRole('button', { name: 'Go live' }));
    expect(await screen.findByRole('link', { name: /Join live/ }, W)).toBeInTheDocument();
    expect(screen.getByText(/Zoom meetings open in Zoom for now/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Watch here' })).not.toBeInTheDocument();
  });
});

describe('Meetings', () => {
  it('a host starts a meeting in a Room and joins; in the preview no one is on video', { timeout: 20000 }, async () => {
    await saveLiveSettings(admin(), { meetingsOn: true });
    const user = userEvent.setup();
    const router = renderAt('/spaces/crew-call', 'admin');
    const card = await screen.findByRole('region', { name: 'Meetings' }, W);
    await user.click(within(card).getByRole('button', { name: 'Start a meeting' }));
    const dialog = await screen.findByRole('dialog', { name: /Start a meeting in Crew Call/ }, W);
    expect(within(dialog).getByText(/Up to 10 people at a time/)).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Title'), 'Table read');
    await waitFor(() => expect(within(dialog).getByLabelText('Title')).toHaveValue('Table read'), W);
    await user.click(within(dialog).getByRole('button', { name: 'Start meeting' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Table read' }, W)).toBeInTheDocument();
    expect(router.state.location.pathname).toMatch(/^\/meetings\//);
    await user.click(screen.getByRole('button', { name: 'Join meeting' }));
    expect(await screen.findByText('Preview only: no camera is opened and no one is on video.', undefined, W)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Leave' }));
    expect(await screen.findByText('You left the meeting.', undefined, W)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'End meeting' }));
    expect(await screen.findByText('This meeting has ended.', undefined, W)).toBeInTheDocument();
  });

  it('a scheduled meeting waits for its host; members below Live’s tier are asked to upgrade; members can’t start one', { timeout: 20000 }, async () => {
    await saveLiveSettings(admin(), { meetingsOn: true });
    const later = await scheduleMeeting(admin(), { spaceId: 'space-crew', title: 'Budget clinic', description: 'Bring numbers.', startsAt: new Date(Date.now() + 86_400_000).toISOString() });
    await scheduleMeeting(admin(), { spaceId: 'space-crew', title: 'Crew huddle', description: '', startsAt: null });
    const lounge = await scheduleMeeting(admin(), { spaceId: 'space-collective', title: 'Lounge hangout', description: '', startsAt: null });
    renderAt(`/meetings/${later.ok ? later.value : ''}`, 'lab');
    expect(await screen.findByRole('heading', { level: 2, name: /^Starts / }, W)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start meeting' })).not.toBeInTheDocument();
    renderAt('/spaces/crew-call', 'lab');
    const card = await screen.findByRole('region', { name: 'Meetings' }, W);
    expect(within(card).getByRole('link', { name: 'Crew huddle' })).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Start a meeting' })).not.toBeInTheDocument();
    renderAt(`/meetings/${lounge.ok ? lounge.value : ''}`, 'applicant');
    // Below Live's tier, Live's own gate answers before the meeting page (the database refuses the join too).
    expect((await screen.findAllByRole('heading', { name: /Live is part of Collective\+ Emerging/ }, W)).length).toBeGreaterThan(0);
  });

  it('meetings stay hidden while switched off', async () => {
    renderAt('/spaces/crew-call', 'admin');
    expect(await screen.findByRole('button', { name: 'Go live' }, W)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Meetings' })).not.toBeInTheDocument();
  });
});
