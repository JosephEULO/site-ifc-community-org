/** Group calls (MSG-003): the grid, what is sent, the preview's group rules, and the call window as people come and go. */
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/app/router';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { resetDemoCollab, setBlocked } from '@/core/collab/mockCollab';
import { addToCall, answerCall, callSignal, getCall, endCall, resetMessengerDemo, startCall } from '@/core/messenger';
import { gridFor } from './CallGroup';
import { share } from './callTracks';
import { useCallStore } from './callStore';

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const maya = buildViewer('m-maya');
const theo = buildViewer('m-theo');
const rosa = buildViewer('m-rosa');
const SWITCHES = ['messages', 'docked_desktop_chat', 'messenger_chat_heads', 'messenger_group_calls', 'message_member_search'] as const;
beforeEach(() => { resetMessengerDemo(); for (const k of SWITCHES) adminStore.setModule(k, true); });
afterEach(() => {
  cleanup();
  for (const k of SWITCHES) if (k !== 'messages') adminStore.setModule(k, false);
  resetMessengerDemo(); resetDemoCollab();
  act(() => { useCallStore.getState().clear(); });
});

describe('the grid', () => {
  it('uses the space: side by side when wide, stacked when tall, never narrower than a face needs', () => {
    expect(gridFor(2, 780, 300).columns).toBe(2);
    expect(gridFor(6, 780, 300).columns).toBe(3);
    expect(gridFor(6, 336, 380).columns).toBe(2);
    expect(gridFor(2, 336, 480).columns).toBe(1);
    for (let n = 1; n <= 25; n++) for (const [w, h] of [[780, 300], [336, 380], [217, 200]] as const) {
      const g = gridFor(n, w, h);
      expect(g.columns * g.width + (g.columns - 1) * 6).toBeLessThanOrEqual(w);
      expect(g.width).toBeGreaterThanOrEqual(96);
      expect(g.height).toBeGreaterThanOrEqual(84);
    }
  });
});

describe('what is sent', () => {
  it('the camera button changes only the picture, and the microphone button only the sound', () => {
    const track = () => ({ enabled: true });
    const sound = track(); const picture = track();
    const stream = { getAudioTracks: () => [sound], getVideoTracks: () => [picture] } as unknown as MediaStream;
    share(stream, { mic: true, camera: false });
    expect([sound.enabled, picture.enabled]).toEqual([true, false]);
    // Muted, then the camera back on: still muted.
    share(stream, { mic: false, camera: true });
    expect([sound.enabled, picture.enabled]).toEqual([false, true]);
  });
});

describe('group calls in the preview', () => {
  const begin = async () => {
    const r = await startCall(maya, 'm-theo', 'voice');
    if (!r.ok) throw new Error(r.errors[0]);
    await answerCall(theo, r.value.id, true);
    return r.value.id;
  };
  it('switch off: nobody can be added, and a call says nothing about it', async () => {
    adminStore.setModule('messenger_group_calls', false);
    const id = await begin();
    expect((await getCall(maya, id))?.maxPeople).toBeUndefined();
    expect((await addToCall(maya, id, ['m-rosa'])).ok).toBe(false);
    expect((await callSignal(rosa)).incoming).toBeNull();
  });
  it('rings the person added, goes on when someone leaves, and ends when one is left', async () => {
    const id = await begin();
    const r = await addToCall(maya, id, ['m-rosa']);
    expect(r).toMatchObject({ ok: true, value: { notAdded: [] } });
    const ring = (await callSignal(rosa)).incoming;
    expect(ring).toMatchObject({ id, status: 'ringing', other: { id: 'm-maya' } });
    await answerCall(rosa, id, true);
    await endCall(theo, id);
    expect(await getCall(theo, id)).toBeNull();
    expect((await getCall(maya, id))?.people?.map((p) => p.id)).toEqual(['m-maya', 'm-rosa']);
    await endCall(rosa, id);
    expect((await getCall(maya, id))?.status).toBe('ended');
  });
  it('someone who blocked the inviter is only "not added", like someone on another call', async () => {
    const id = await begin();
    setBlocked(maya, 'm-rosa', true);
    const other = await startCall(buildViewer('m-joseph'), 'm-sam', 'voice');
    expect(other.ok).toBe(true);
    expect(await addToCall(maya, id, ['m-rosa', 'm-sam'])).toMatchObject({ ok: true, value: { notAdded: ['m-rosa', 'm-sam'] } });
  });
});

describe('the call window', () => {
  it('Add people, pick someone, and the window becomes the group, with who joined and left said once', { timeout: 20000 }, async () => {
    const user = userEvent.setup();
    useSession.setState({ accountId: 'member' });
    const router = createMemoryRouter(routes, { initialEntries: ['/connections'] });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>);
    await waitFor(() => expect(document.querySelector('main')).toBeTruthy(), { timeout: 15000 });
    const r = await startCall(maya, 'm-theo', 'voice');
    if (!r.ok) throw new Error(r.errors[0]);
    await answerCall(theo, r.value.id, true);
    const now = async () => { const c = await getCall(maya, r.value.id); act(() => { useCallStore.setState({ call: c }); }); };
    await now();
    await user.click(await screen.findByRole('button', { name: 'Add people' }));
    const panel = screen.getByRole('dialog', { name: 'Add people to the call' });
    expect(within(panel).getByRole('button', { name: 'Choose who to call' })).toBeDisabled();
    await user.type(within(panel).getByRole('searchbox'), 'rosa');
    await user.click(await within(panel).findByRole('checkbox', { name: /Rosa/ }));
    await user.click(within(panel).getByRole('button', { name: 'Call 1 person' }));
    const group = await screen.findByRole('dialog', { name: 'Group call' });
    expect(within(group).getByRole('listitem', { name: /^Rosa.*Calling/ })).toBeInTheDocument();
    await answerCall(rosa, r.value.id, true); await now();
    expect(await within(group).findByText(/Rosa.* joined\./)).toBeInTheDocument();
    await endCall(theo, r.value.id); await now();
    expect(await within(group).findByText(/Theo Marsh left\./)).toBeInTheDocument();
    expect(within(group).getAllByRole('listitem')).toHaveLength(2);
  });
});
