/**
 * Room features in the preview, kept in this tab and following the data service's rules
 * (cloudflare/data/src/modules/roomFeatures.js) so the screens behave the same.
 */
import type { Member, Viewer } from '../types';
import type { WriteResult } from '../profile/schema';
import type { Film } from '../collab/types';
import { adminStore, spaceStore } from '../api/adminStore';
import { membershipStore } from '../api/membershipStore';
import { store } from '../api/store';
import { canModerateInSpace, isSuperAdmin } from '../permissions';
import * as films from '../collab/mockCollab';
import { ROOM_CHAT_LIMIT, WELCOME_LIMIT, type RoomChat, type RoomChatMessage } from './types';

const ok = <T,>(value: T): WriteResult<T> => ({ ok: true, value });
const fail = <T,>(...errors: string[]): WriteResult<T> => ({ ok: false, errors });
const newId = () => (globalThis.crypto?.randomUUID?.() ?? `m-${Math.random().toString(36).slice(2)}`);
const delay = <T,>(value: T) => new Promise<T>((r) => setTimeout(() => r(value), 30));

/** The viewer as the demo stores know them, never as the screen claims. */
const memberOf = (claimed: Viewer) => (claimed.member ? store.byId(claimed.member.id) ?? null : null);
const on = (spaceId: string, feature: Parameters<typeof adminStore.isSpaceModuleOn>[1]) => adminStore.isSpaceModuleOn(spaceId, feature);
const canEdit = (claimed: Viewer, spaceId: string) => {
  const space = spaceStore.byId(spaceId);
  return Boolean(memberOf(claimed) && space && canModerateInSpace(claimed, space));
};

let chats: Record<string, (RoomChatMessage & { authorId: string })[]> = {};
/** Tests start from an empty chat. */
export function resetRoomFeatures() { chats = {}; }

export async function setRoomWelcome(claimed: Viewer, spaceId: string, text: string): Promise<WriteResult<string | null>> {
  if (!canEdit(claimed, spaceId)) return fail("You can't change this Room's welcome.");
  const body = text.replace(/\r\n?/g, '\n').trim();
  if ([...body].length > WELCOME_LIMIT) return fail(`A welcome can be up to ${WELCOME_LIMIT.toLocaleString('en-US')} characters.`);
  const next = body === '' ? null : body;
  adminStore.setSpaceSettings(spaceId, { ...adminStore.spaceSettings(spaceId), welcomeBody: next });
  return delay(ok(next));
}

export async function setRoomJobDepartments(claimed: Viewer, spaceId: string, departments: string[]): Promise<WriteResult<string[]>> {
  if (!canEdit(claimed, spaceId)) return fail("You can't change this Room's job departments.");
  const clean = [...new Set(departments.map((d) => d.trim()).filter(Boolean))];
  if (clean.length > 20) return fail('Pick up to 20 departments.');
  adminStore.setSpaceSettings(spaceId, { ...adminStore.spaceSettings(spaceId), jobDepartments: clean });
  return delay(ok(clean));
}

/** Listed rough cuts by the Room's members, while the switch is on. */
export async function roomRoughCuts(claimed: Viewer, spaceId: string): Promise<Film[]> {
  if (!on(spaceId, 'rough_cuts')) return [];
  const members = new Set(membershipStore.membersOf(spaceId));
  return (await films.listFilms(claimed, 'rough_cut')).filter((f) => f.status === 'listed' && members.has(f.owner.id)).slice(0, 24);
}

/** The Room's members who filled in a portfolio, for signed-in readers, while the switch is on. */
export async function roomShowcase(claimed: Viewer, spaceId: string): Promise<Member[]> {
  const space = spaceStore.byId(spaceId);
  const me = memberOf(claimed);
  if (!space || !me || !on(spaceId, 'showcase')) return [];
  if (space.visibility === 'private' && !membershipStore.has(me.id, spaceId) && !isSuperAdmin(claimed)) return [];
  const people = membershipStore.membersOf(spaceId).map((id) => store.byId(id)).filter((m): m is Member => Boolean(m));
  return delay(people.filter((m) => Object.values(m.portfolio ?? {}).some((list) => list.length > 0))
    .sort((a, b) => a.displayName.localeCompare(b.displayName)).slice(0, 60));
}

function chatAccess(claimed: Viewer, spaceId: string) {
  const space = spaceStore.byId(spaceId);
  const me = memberOf(claimed);
  if (!space || !me || !on(spaceId, 'room_chat')) return null;
  const member = membershipStore.has(me.id, spaceId);
  const looksAfter = canModerateInSpace(claimed, space);
  return member || looksAfter ? { me, member, looksAfter } : null;
}

export async function roomChat(claimed: Viewer, spaceId: string): Promise<RoomChat | null> {
  const a = chatAccess(claimed, spaceId);
  if (!a) return delay(null);
  const messages = (chats[spaceId] ?? []).filter((m) => !m.hidden || a.looksAfter).slice(-100).map(({ authorId: _x, ...m }) => m);
  return delay({ canPost: a.member, canHide: a.looksAfter, messages });
}

export async function postRoomChat(claimed: Viewer, spaceId: string, body: string): Promise<WriteResult<string>> {
  const a = chatAccess(claimed, spaceId);
  if (!a || !a.member) return fail('Join this Room to chat in it.');
  const words = body.trim();
  if (!words) return fail('Write a message first.');
  if ([...words].length > ROOM_CHAT_LIMIT) return fail('Keep a message to 1,000 characters.');
  const minuteAgo = new Date(Date.now() - 60_000).toISOString();
  if ((chats[spaceId] ?? []).filter((m) => m.authorId === a.me.id && m.createdAt > minuteAgo).length >= 10) return fail('Slow down a little: 10 messages a minute at most.');
  const id = newId();
  const author = { id: a.me.id, handle: a.me.handle, displayName: a.me.displayName, avatar: a.me.avatar };
  chats = { ...chats, [spaceId]: [...(chats[spaceId] ?? []), { id, authorId: a.me.id, author, body: words, createdAt: new Date().toISOString(), hidden: false }] };
  return delay(ok(id));
}

export async function hideRoomChat(claimed: Viewer, spaceId: string, messageId: string, hidden: boolean): Promise<WriteResult<true>> {
  const a = chatAccess(claimed, spaceId);
  if (!a || !a.looksAfter) return fail("Only this Room's moderators and the community team can hide messages.");
  if (!(chats[spaceId] ?? []).some((m) => m.id === messageId)) return fail("That message isn't here.");
  chats = { ...chats, [spaceId]: (chats[spaceId] ?? []).map((m) => (m.id === messageId ? { ...m, hidden } : m)) };
  return delay(ok(true as const));
}

