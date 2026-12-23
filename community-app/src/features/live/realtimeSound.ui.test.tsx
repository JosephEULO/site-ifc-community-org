/**
 * The microphone and the camera are apart, in calls and in Meetings (MSG-004; the faults were live since MSG-001): what is
 * really sent after muting, switching the camera and joining again. The real RealtimeRoom, with fake connections and tracks.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminStore } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import type { Meeting } from '@/core/live';
import type { MessengerCall } from '@/core/messenger';
import { CallLayer } from '@/features/messenger/CallLayer';
import { useCallStore } from '@/features/messenger/callStore';
import { RealtimeMeetingRoom } from './RealtimeMeetingRoom';

// The shared test setup has already loaded the app's modules: load them again, so the stand-ins below are used.
vi.hoisted(() => { vi.resetModules(); });
const answer = vi.hoisted(() => async (b: Record<string, unknown>) => ({ status: 200, body: b.action === 'publish' ? { sessionDescription: { type: 'answer', sdp: 'v=0' } } : { peers: [] } }));
const state = vi.hoisted(() => ({ call: null as unknown }));
vi.mock('@/core/live', async (real) => ({ ...(await real<object>()), realtimeCall: answer }));
vi.mock('@/core/messenger', async (real) => ({ ...(await real<object>()), callMediaReady: true, callRoomCall: answer, getCall: async () => state.call, callSignal: async () => ({ incoming: null, current: null }) }));

class Peer extends EventTarget {
  iceGatheringState = 'complete'; localDescription: unknown = null; n = 0;
  addTransceiver() { return { mid: String(this.n++) }; }
  async createOffer() { return { type: 'offer', sdp: 'v=0' }; }
  async setLocalDescription(d: unknown) { this.localDescription = d; }
  async setRemoteDescription() { /* nothing to connect */ }
  close() { /* nothing to close */ }
}
interface Track { kind: string; enabled: boolean; stop(): void }
let opened: Track[][] = [];
const sent = () => { const t = opened.at(-1)!; return { sound: t.find((x) => x.kind === 'audio')?.enabled, picture: t.find((x) => x.kind === 'video')?.enabled }; };
const media = vi.fn(async (c: MediaStreamConstraints) => {
  const tracks = [...(c.audio ? ['audio'] : []), ...(c.video ? ['video'] : [])].map((kind): Track => ({ kind, enabled: true, stop() { this.enabled = false; } }));
  opened.push(tracks);
  return { getTracks: () => tracks, getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'), getVideoTracks: () => tracks.filter((t) => t.kind === 'video') } as unknown as MediaStream;
});
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

beforeEach(() => {
  opened = []; media.mockClear();
  vi.stubGlobal('RTCPeerConnection', Peer);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: media } });
  useSession.setState({ accountId: 'member' });
  for (const k of ['docked_desktop_chat', 'messenger_chat_heads'] as const) adminStore.setModule(k, true);
});
afterEach(() => {
  cleanup(); act(() => { useCallStore.getState().clear(); });
  for (const k of ['docked_desktop_chat', 'messenger_chat_heads'] as const) adminStore.setModule(k, false);
  vi.unstubAllGlobals(); Reflect.deleteProperty(navigator, 'mediaDevices');
});

describe('a call', () => {
  const call = (over: Partial<MessengerCall>): MessengerCall => ({ id: 'c1', kind: 'video', status: 'accepted', direction: 'outgoing', createdAt: new Date().toISOString(), answeredAt: new Date().toISOString(), endedAt: null, other: { id: 'm-theo', handle: 'theo', displayName: 'Theo Marsh', avatar: { from: '#000', to: '#111', alt: 'Theo' } }, ...over });
  const show = (c: MessengerCall) => { state.call = c; act(() => { useCallStore.setState({ call: c }); }); };

  it('camera off: still heard. Mute, camera off, camera on: still muted', async () => {
    const user = userEvent.setup();
    wrap(<CallLayer />); show(call({}));
    await waitFor(() => expect(opened).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Turn camera off' }));
    expect(sent()).toEqual({ sound: true, picture: false });
    await user.click(screen.getByRole('button', { name: 'Turn camera on' }));
    await user.click(screen.getByRole('button', { name: 'Mute' }));
    await user.click(screen.getByRole('button', { name: 'Turn camera off' }));
    await user.click(screen.getByRole('button', { name: 'Turn camera on' }));
    expect(sent()).toEqual({ sound: false, picture: true });
    expect(screen.getByRole('button', { name: 'Unmute' })).toBeInTheDocument();
  });

  it('muted and camera off while it still rings: nothing is heard or seen once they answer, nor after connecting again', async () => {
    const user = userEvent.setup();
    wrap(<CallLayer />); show(call({ status: 'ringing', answeredAt: null }));
    await user.click(await screen.findByRole('button', { name: 'Mute' }));
    await user.click(screen.getByRole('button', { name: 'Turn camera off' }));
    show(call({}));
    await waitFor(() => expect(opened).toHaveLength(1));
    await waitFor(() => expect(sent()).toEqual({ sound: false, picture: false }));
    // The call's connection is made again: a new room, with new tracks.
    show(call({ status: 'ringing', answeredAt: null })); show(call({}));
    await waitFor(() => expect(opened).toHaveLength(2));
    await waitFor(() => expect(sent()).toEqual({ sound: false, picture: false }));
    await new Promise((r) => setTimeout(r, 50));
    expect(sent()).toEqual({ sound: false, picture: false });
  });
});

describe('a meeting', () => {
  const meeting = { id: 'meet-1' } as unknown as Meeting;
  it('camera off: still heard, with Mute still there. Mute, camera off, camera on: still muted, and after joining again', async () => {
    const user = userEvent.setup();
    wrap(<RealtimeMeetingRoom meeting={meeting} canRun={false} />);
    await user.click(screen.getByRole('button', { name: /^Join/ }));
    // Nothing is shared, so there is nothing to mute, until the camera is first turned on.
    const on = await screen.findByRole('button', { name: 'Turn camera on' });
    expect(screen.queryByRole('button', { name: 'Mute' })).not.toBeInTheDocument();
    await user.click(on);
    await user.click(await screen.findByRole('button', { name: 'Turn camera off' }));
    expect(sent()).toEqual({ sound: true, picture: false });
    await user.click(screen.getByRole('button', { name: 'Mute' }));
    await user.click(await screen.findByRole('button', { name: 'Turn camera on' }));
    await screen.findByRole('button', { name: 'Turn camera off' });
    expect(sent()).toEqual({ sound: false, picture: true });
    await user.click(screen.getByRole('button', { name: /^Leave/ }));
    await user.click(await screen.findByRole('button', { name: 'Join again' }));
    await user.click(await screen.findByRole('button', { name: 'Turn camera on' }));
    await screen.findByRole('button', { name: 'Unmute' });
    expect(opened).toHaveLength(2);
    expect(sent()).toEqual({ sound: false, picture: true });
  });
});
