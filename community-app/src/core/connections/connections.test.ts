import { beforeEach, describe, expect, it } from 'vitest';
import { adminStore } from '../api/adminStore';
import { buildViewer, getNotifications } from '../api/mockApi';
import { DEMO_MEMBERS } from '../demo';
import { removeDemoContent } from '../demo/mockDemo';
import { canMessage } from '../collab/mockCollab';
import { store } from '../api/store';
import * as c from './mockConnections';

const as = (id: string | null) => buildViewer(id);

describe('connections (preview data, same rules as the database)', () => {
  beforeEach(() => { c.resetDemoConnections(); adminStore.replaceModules({}); });

  it('asks, accepts and removes; each side hears what matters to them', async () => {
    expect(await c.sendConnectionRequest(as('m-sam'), 'm-theo')).toEqual({ ok: true, value: 'sent' });
    expect(await c.sendConnectionRequest(as('m-sam'), 'm-theo')).toEqual({ ok: true, value: 'sent' });
    expect((await c.getConnectionStates(as('m-sam')))['m-theo']?.state).toBe('sent');
    expect((await c.getConnectionStates(as('m-theo')))['m-sam']?.state).toBe('received');
    expect((await getNotifications(as('m-theo')))[0]).toMatchObject({ kind: 'connection_request', link: '/connections/received' });
    expect((await c.sendConnectionRequest(as('m-sam'), 'm-sam')).ok).toBe(false);

    const req = (await c.getMyConnections(as('m-theo'))).received.find((e) => e.member.id === 'm-sam')!;
    expect((await c.answerConnectionRequest(as('m-maya'), req.requestId, true)).ok).toBe(false);
    expect(await c.answerConnectionRequest(as('m-theo'), req.requestId, true)).toEqual({ ok: true, value: 'connected' });
    expect((await getNotifications(as('m-sam')))[0]).toMatchObject({ kind: 'connection_accepted', link: '/connections' });
    expect((await c.getMyConnections(as('m-sam'))).connections.map((e) => e.member.id)).toEqual(['m-theo']);

    expect(await c.removeConnection(as('m-theo'), 'm-sam')).toEqual({ ok: true, value: true });
    expect((await c.getConnectionStates(as('m-sam')))['m-theo']).toBeUndefined();
  });

  it('declining and withdrawing are quiet; asking back connects', async () => {
    // Rosa's sample request to Maya: Maya declines.
    const req = (await c.getMyConnections(as('m-maya'))).received[0]!;
    expect(await c.pendingConnectionCount(as('m-maya'))).toBe(1);
    expect(await c.answerConnectionRequest(as('m-maya'), req.requestId, false)).toEqual({ ok: true, value: 'none' });
    expect(await c.pendingConnectionCount(as('m-maya'))).toBe(0);
    expect((await getNotifications(as('m-maya'))).some((n) => n.kind === 'connection_request')).toBe(false);
    // Quiet: Rosa still sees it as waiting, and asking again sends nothing.
    expect((await c.getConnectionStates(as('m-rosa')))['m-maya']?.state).toBe('sent');
    expect(await c.sendConnectionRequest(as('m-rosa'), 'm-maya')).toEqual({ ok: true, value: 'sent' });
    expect(await c.pendingConnectionCount(as('m-maya'))).toBe(0);
    // Withdrawing takes the notice with it.
    await c.sendConnectionRequest(as('m-sam'), 'm-theo');
    expect(await c.removeConnection(as('m-sam'), 'm-theo')).toEqual({ ok: true, value: true });
    expect((await getNotifications(as('m-theo'))).some((n) => n.kind === 'connection_request')).toBe(false);
    // Sending again within 30 days puts it back in Theo's list, with no second notice; a fourth try is too many.
    await c.sendConnectionRequest(as('m-sam'), 'm-theo');
    expect(await c.pendingConnectionCount(as('m-theo'))).toBe(1);
    expect((await getNotifications(as('m-theo'))).some((n) => n.kind === 'connection_request')).toBe(false);
    await c.removeConnection(as('m-sam'), 'm-theo');
    await c.sendConnectionRequest(as('m-sam'), 'm-theo');
    await c.removeConnection(as('m-sam'), 'm-theo');
    expect((await c.sendConnectionRequest(as('m-sam'), 'm-theo')).ok).toBe(false);
    // Rosa asked Joseph; Joseph asking back connects them.
    expect(await c.sendConnectionRequest(as('m-joseph'), 'm-rosa')).toEqual({ ok: true, value: 'connected' });
  });

  it('demo people accept at once and leave with the demo clean-up', async () => {
    adminStore.setModule('demo_content', true);
    const demo = DEMO_MEMBERS[0]!.id;
    expect(await c.sendConnectionRequest(as('m-maya'), demo)).toEqual({ ok: true, value: 'connected' });
    expect((await c.getMyConnections(as('m-maya'))).connections.map((e) => e.member.id)).toContain(demo);
    expect((await getNotifications(as('m-maya'))).some((n) => n.kind === 'connection_accepted')).toBe(true);
    expect((await removeDemoContent(as('m-joseph'))).ok).toBe(true);
    adminStore.setModule('demo_content', true);
    expect((await c.getConnectionStates(as('m-maya')))[demo]).toBeUndefined();
    expect((await getNotifications(as('m-maya'))).some((n) => n.kind === 'connection_accepted')).toBe(false);
  });

  it('switched off: nothing shows and no one can ask', async () => {
    await c.sendConnectionRequest(as('m-sam'), 'm-maya');
    adminStore.setModule('connections', false);
    expect((await getNotifications(as('m-maya'))).some((n) => n.kind === 'connection_request')).toBe(false);
    expect(await c.getMyConnections(as('m-maya'))).toEqual({ connections: [], received: [], sent: [] });
    expect(await c.pendingConnectionCount(as('m-maya'))).toBe(0);
    expect((await c.sendConnectionRequest(as('m-maya'), 'm-sam')).ok).toBe(false);
  });
  it('connected members can message each other without a shared Space', async () => {
    // Someone Sam can't message today (no shared Space, "People in my Spaces").
    const others = store.all().filter((m) => m.id.startsWith('m-') && m.id !== 'm-sam');
    let target: string | undefined;
    for (const m of others) if (!(await canMessage(as('m-sam'), m.id))) { target = m.id; break; }
    expect(target).toBeDefined();
    await c.sendConnectionRequest(as('m-sam'), target!);
    expect(await canMessage(as('m-sam'), target!)).toBe(false);
    const req = (await c.getMyConnections(as(target!))).received.find((e) => e.member.id === 'm-sam')!;
    await c.answerConnectionRequest(as(target!), req.requestId, true);
    expect(await canMessage(as('m-sam'), target!)).toBe(true);
    adminStore.setModule('connections', false);
    expect(await canMessage(as('m-sam'), target!)).toBe(false);
  });
});
