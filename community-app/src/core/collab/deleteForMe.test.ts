/**
 * Delete notifications and messages (delete_notifications_messages; Joey, 2026-11-28: "Allow members to delete
 * notifications and messages") in the preview: off to start; deleting messages is for yourself only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer, deleteNotifications } from '@/core/api/mockApi';
import { communityStore } from '@/core/api/communityStore';
import * as c from './mockCollab';

const as = (id: string) => buildViewer(id);
const CONV = 'conv-theo-maya';

afterEach(() => adminStore.setModule('delete_notifications_messages', false));

describe('delete_notifications_messages', () => {
  it('starts off, and every delete is refused', async () => {
    expect(adminStore.isModuleOn('delete_notifications_messages')).toBe(false);
    expect((await deleteNotifications(as('m-maya'))).ok).toBe(false);
    expect((await c.deleteConversationForMe(as('m-maya'), CONV)).ok).toBe(false);
  });

  it('notifications: delete one, then clear all, only your own', async () => {
    adminStore.setModule('delete_notifications_messages', true);
    communityStore.addNotification({ memberId: 'm-maya', kind: 'invite_accepted', actorId: 'm-jordan', detail: 'a' } as never);
    communityStore.addNotification({ memberId: 'm-maya', kind: 'invite_accepted', actorId: 'm-jordan', detail: 'b' } as never);
    communityStore.addNotification({ memberId: 'm-theo', kind: 'invite_accepted', actorId: 'm-jordan', detail: 'c' } as never);
    const mine = communityStore.notifications('m-maya');
    const theirs = communityStore.notifications('m-theo');
    expect(await deleteNotifications(as('m-maya'), [mine[0]!.id, theirs[0]!.id])).toEqual({ ok: true, value: 1 });
    expect(communityStore.notifications('m-maya')).toHaveLength(mine.length - 1);
    await deleteNotifications(as('m-maya'));
    expect(communityStore.notifications('m-maya')).toHaveLength(0);
    expect(communityStore.notifications('m-theo').length).toBeGreaterThan(0);
  });

  it('messages: one message or the whole chat goes for you only; a new message brings the chat back', async () => {
    adminStore.setModule('delete_notifications_messages', true);
    const before = (await c.getConversation(as('m-maya'), CONV))!.messages;
    const first = before[0]!;
    expect((await c.deleteMessageForMe(as('m-maya'), CONV, first.id)).ok).toBe(true);
    expect((await c.getConversation(as('m-maya'), CONV))!.messages.some((m) => m.id === first.id)).toBe(false);
    expect((await c.getConversation(as('m-theo'), CONV))!.messages.some((m) => m.id === first.id)).toBe(true);
    expect((await c.deleteMessageForMe(as('m-june'), CONV, first.id)).ok).toBe(false);

    expect((await c.deleteConversationForMe(as('m-maya'), CONV)).ok).toBe(true);
    expect((await c.listConversations(as('m-maya'))).some((x) => x.id === CONV)).toBe(false);
    expect((await c.listConversations(as('m-theo'))).some((x) => x.id === CONV)).toBe(true);
    await new Promise((r) => setTimeout(r, 5));
    expect((await c.sendMessage(as('m-theo'), 'm-maya', 'Still on for Friday?')).ok).toBe(true);
    const back = (await c.listConversations(as('m-maya'))).find((x) => x.id === CONV)!;
    expect(back.unread).toBe(1);
    expect((await c.getConversation(as('m-maya'), CONV))!.messages.map((m) => m.body)).toEqual(['Still on for Friday?']);

    // Switched off again, nothing was removed: everything shows as before.
    adminStore.setModule('delete_notifications_messages', false);
    expect((await c.getConversation(as('m-maya'), CONV))!.messages.length).toBe(before.length + 1);
  });
});
