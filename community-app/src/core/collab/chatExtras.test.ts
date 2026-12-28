/**
 * Docked chat extras (coordinator relay, 2026-11-28: "build those three: photo sending, message reactions and the
 * 'seen' photo"), each behind its own switch and off to start: chat_photos, message_reactions, read_receipts.
 * The preview's rules here match the data service's (cloudflare/data/test/chat-extras.test.mjs).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { adminStore } from '@/core/api/adminStore';
import { buildViewer } from '@/core/api/mockApi';
import * as c from './mockCollab';

const as = (id: string) => buildViewer(id);
const EXTRAS = ['chat_photos', 'message_reactions', 'read_receipts'] as const;
const PHOTO = { path: 'm-theo/0d9c7f8e-2f6b-4b1e-9d1a-6f3e5c2b1a00.webp', width: 1200, height: 800 };

afterEach(() => EXTRAS.forEach((id) => adminStore.setModule(id, false)));

describe('docked chat extras', () => {
  it('all three start off: no photo send, no reactions, no seen time', async () => {
    EXTRAS.forEach((id) => expect(adminStore.isModuleOn(id)).toBe(false));
    expect(await c.sendMessage(as('m-theo'), 'm-maya', '', PHOTO)).toEqual({ ok: false, errors: ['Photos in messages are switched off right now.'] });
    const { messages, conversation } = (await c.getConversation(as('m-theo'), 'conv-theo-maya'))!;
    expect(await c.reactToMessage(as('m-theo'), 'conv-theo-maya', messages[0]!.id, '❤️')).toEqual({ ok: false, errors: ['Reactions are switched off right now.'] });
    expect(conversation.theirReadAt).toBeUndefined();
  });

  it('chat_photos on: a photo goes with or without words, and both members see it', async () => {
    adminStore.setModule('chat_photos', true);
    expect((await c.sendMessage(as('m-theo'), 'm-maya', '', PHOTO)).ok).toBe(true);
    const theirs = (await c.getConversation(as('m-maya'), 'conv-theo-maya'))!.messages.at(-1)!;
    expect(theirs.image).toMatchObject({ bucket: 'post-images', path: PHOTO.path, width: 1200, height: 800 });
    expect(theirs.body).toBe('');
    expect((await c.sendMessage(as('m-theo'), 'm-maya', '')).ok).toBe(false);
    adminStore.setModule('chat_photos', false);
    expect((await c.getConversation(as('m-maya'), 'conv-theo-maya'))!.messages.at(-1)!.image).toBeUndefined();
  });

  it('message_reactions on: one reaction each, changed or taken back, only the six shown and only by the two members', async () => {
    adminStore.setModule('message_reactions', true);
    const id = (await c.getConversation(as('m-theo'), 'conv-theo-maya'))!.messages[0]!.id;
    expect((await c.reactToMessage(as('m-theo'), 'conv-theo-maya', id, '❤️')).ok).toBe(true);
    expect((await c.reactToMessage(as('m-maya'), 'conv-theo-maya', id, '❤️')).ok).toBe(true);
    let msg = (await c.getConversation(as('m-maya'), 'conv-theo-maya'))!.messages[0]!;
    expect(msg.reactions).toEqual([{ emoji: '❤️', count: 2, mine: true }]);
    expect((await c.reactToMessage(as('m-maya'), 'conv-theo-maya', id, '🔥')).ok).toBe(true);
    expect((await c.reactToMessage(as('m-theo'), 'conv-theo-maya', id, null)).ok).toBe(true);
    msg = (await c.getConversation(as('m-theo'), 'conv-theo-maya'))!.messages[0]!;
    expect(msg.reactions).toEqual([{ emoji: '🔥', count: 1, mine: false }]);
    expect((await c.reactToMessage(as('m-theo'), 'conv-theo-maya', id, '🤡')).ok).toBe(false);
    expect((await c.reactToMessage(as('m-june'), 'conv-theo-maya', id, '❤️')).ok).toBe(false);
  });

  it('read_receipts on: the other member\'s read time comes with the conversation', async () => {
    adminStore.setModule('read_receipts', true);
    await c.markConversationRead(as('m-maya'), 'conv-theo-maya');
    const { conversation } = (await c.getConversation(as('m-theo'), 'conv-theo-maya'))!;
    expect(typeof conversation.theirReadAt).toBe('string');
  });
});
