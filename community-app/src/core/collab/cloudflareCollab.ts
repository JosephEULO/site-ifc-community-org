/**
 * Direct messages, blocking, the Lounge chat and chat reports on the Cloudflare data service (piece 4 of
 * App-Switch-Map.md). The data service follows the rules in supabase/migrations/20261113130000_community_features_two.sql
 * and later changes; these only shape rows, as supabaseCollab.ts does. Projects, casting calls, jobs and films (piece 6)
 * come from ./cloudflareListings.ts and ./cloudflareFilms.ts.
 */
import type { Viewer } from '../types';
import type { WriteResult } from '../profile/schema';
import { adminStore } from '../api/adminStore';
import { pictureSrc } from '../api/supabaseApi';
import { call, type DataError } from '../api/cloudflareClient';
import { GUIDE_PROFILE_ID } from '../guide/types';
import type * as Mock from './mockCollab';
import { uploadCallMessageToMedia } from '../api/cloudflareMedia';
import type { ChatImage, ChatReportItem, Conversation, LoungeMessage, MemberCard, MessageClip, MessageReaction, RecipientCard } from './types';

const fail = <T,>(e: DataError): WriteResult<T> => ({ ok: false, errors: e.errors });
const uid = (v: Viewer) => v.member?.id ?? null;
const id = (s: string) => encodeURIComponent(s);
const done = (r: { ok: true; value: unknown } | { ok: false; error: DataError }): WriteResult<true> => (r.ok ? { ok: true, value: true } : fail(r.error));
const value = <T,>(r: { ok: true; value: T } | { ok: false; error: DataError }): WriteResult<T> => (r.ok ? { ok: true, value: r.value } : fail(r.error));
/** Reads the screens treat as "nothing yet" when they fail, as the Supabase reads did. */
async function quiet<T>(path: string, empty: T): Promise<T> {
  const r = await call<T>(path);
  return r.ok && r.value != null ? r.value : empty;
}

interface CardRow { id: string; handle: string; display_name?: string; displayName?: string; avatar: { url?: string; path?: string } | null; isAi?: boolean; aiTag?: boolean; isDemo?: boolean }
const toCard = (r: CardRow | null | undefined): MemberCard | null => {
  if (!r) return null;
  const name = r.display_name ?? r.displayName ?? '';
  const isAi = r.isAi ?? r.id === GUIDE_PROFILE_ID;
  return { id: r.id, handle: r.handle, displayName: name, avatar: { from: '#2a2118', to: '#0b0b0d', alt: name, src: pictureSrc(r.avatar) }, ...(isAi ? { isAi: true, ...(r.aiTag === false ? { aiTagOff: true } : {}) } : {}), ...(r.isDemo ? { isDemo: true } : {}) };
};
const DELETED: MemberCard = { id: '', handle: '', displayName: 'Deleted member', avatar: { from: '#2a2118', to: '#0b0b0d', alt: '' } };

// Direct messages ---------------------------------------------------------------------------------------------

// The Messages switch turns messaging off everywhere: the dock tab, the top-bar panel and Message buttons (code check H5).
export const messageAccess: typeof Mock.messageAccess = (claimed) => ({ canUse: Boolean(uid(claimed)) && adminStore.isModuleOn('messages') });

export const canMessage: typeof Mock.canMessage = async (claimed, memberId) =>
  Boolean(uid(claimed)) && (await quiet<boolean>(`/messages/can/${id(memberId)}`, false)) === true;

/** The New message box's search (message_member_search): everyone who matches, each with canMessage from the data service. */
export const findMessageRecipients: typeof Mock.findMessageRecipients = async (claimed, query) => {
  const q = query.trim().replace(/^@+/, '').trim();
  if (!uid(claimed) || !q) return [];
  return (await quiet<(CardRow & { canMessage?: boolean })[]>(`/messages/recipients?q=${encodeURIComponent(q)}`, []))
    .map((r) => { const c = toCard(r); return c ? { ...c, canMessage: r.canMessage !== false } : null; })
    .filter((c): c is RecipientCard => Boolean(c));
};

interface ConversationRow { conversation_id: string; member: CardRow; last_body: string | null; last_sender: string | null; last_message_at: string; unread: number; archived: boolean; can_reply: boolean; their_read_at?: string | null; last_clip?: Conversation['lastClip'] }
const toConversation = (r: ConversationRow, me: string | null): Conversation => ({
  id: r.conversation_id, member: toCard(r.member)!, lastBody: r.last_body, lastFromMe: r.last_sender === me, lastMessageAt: r.last_message_at,
  unread: Number(r.unread), archived: r.archived, canReply: r.can_reply,
  ...(r.last_clip ? { lastClip: r.last_clip } : {}),
  ...(r.their_read_at !== undefined ? { theirReadAt: r.their_read_at } : {}),
});

export const listConversations: typeof Mock.listConversations = async (claimed, includeArchived = false) => {
  if (!uid(claimed)) return [];
  const rows = await quiet<ConversationRow[]>(`/conversations${includeArchived ? '?archived=1' : ''}`, []);
  return rows.map((r) => toConversation(r, uid(claimed)));
};

export const unreadMessageCount: typeof Mock.unreadMessageCount = async (claimed) =>
  uid(claimed) ? quiet<number>('/conversations/unread-count', 0) : 0;

export const getConversation: typeof Mock.getConversation = async (claimed, convId) => {
  const conversation = (await listConversations(claimed, true)).find((c) => c.id === convId);
  if (!conversation) return null;
  const rows = await quiet<{ id: string; sender_id: string | null; body: string; created_at: string; image?: ChatImage; clip?: MessageClip; reactions?: MessageReaction[] }[]>(`/conversations/${id(convId)}/messages`, []);
  return { conversation, messages: rows.map((m) => ({ id: m.id, senderId: m.sender_id, body: m.body, createdAt: m.created_at, ...(m.image ? { image: m.image } : {}), ...(m.clip ? { clip: m.clip } : {}), ...(m.reactions ? { reactions: m.reactions } : {}) })) };
};

export const conversationWith: typeof Mock.conversationWith = async (claimed, memberId) =>
  (await listConversations(claimed, true)).find((c) => c.member.id === memberId)?.id ?? null;

export const sendMessage: typeof Mock.sendMessage = async (_claimed, memberId, body, image) =>
  value(await call<string>('/messages/send', { body: { member: memberId, body, ...(image ? { image: { path: image.path, width: image.width ?? null, height: image.height ?? null } } : {}) } }));
// messenger_call_messages: the recording goes to the private media bucket first, then the message carries it.
export const sendCallMessage: typeof Mock.sendCallMessage = async (_claimed, memberId, rec) => {
  const up = await uploadCallMessageToMedia(rec);
  if (!up.ok) return up;
  return value(await call<string>('/messages/send', { body: { member: memberId, body: '', clip: { path: up.value, ms: rec.ms, width: rec.width, height: rec.height } } }));
};
// message_reactions: the data service checks the switch and the set of reactions.
export const reactToMessage: typeof Mock.reactToMessage = async (_claimed, convId, messageId, emoji) =>
  done(await call(`/conversations/${id(convId)}/messages/${id(messageId)}/react`, { body: { emoji } }));
export const markConversationRead: typeof Mock.markConversationRead = async (_claimed, convId) => { await call(`/conversations/${id(convId)}/read`, { body: {} }); };
export const archiveConversation: typeof Mock.archiveConversation = async (_claimed, convId, archived) =>
  done(await call(`/conversations/${id(convId)}/archive`, { body: { archived } }));

// Delete for yourself (delete_notifications_messages): the data service checks the switch; the other person keeps their copy.
export const deleteMessageForMe: typeof Mock.deleteMessageForMe = async (_claimed, convId, messageId) =>
  done(await call(`/conversations/${id(convId)}/messages/${id(messageId)}/delete`, { body: {} }));
export const deleteConversationForMe: typeof Mock.deleteConversationForMe = async (_claimed, convId) =>
  done(await call(`/conversations/${id(convId)}/delete`, { body: {} }));

export const blockedMembers: typeof Mock.blockedMembers = async (claimed) => {
  if (!uid(claimed)) return [];
  return (await quiet<CardRow[]>('/blocks', [])).map(toCard).filter((c): c is MemberCard => Boolean(c));
};
export const setBlocked: typeof Mock.setBlocked = async (_claimed, memberId, blocked) => done(await call('/blocks', { body: { member: memberId, blocked } }));

// The Lounge chat -------------------------------------------------------------------------------------------------

export const listLounge: typeof Mock.listLounge = async (claimed) => {
  if (!uid(claimed)) return [];
  // A message whose author comes back empty is a demo person's while Demo content is off, so it isn't shown, as in the feed.
  return (await quiet<{ id: string; body: string; created_at: string; hidden_at: string | null; author: CardRow | null }[]>('/lounge', []))
    .filter((m) => m.author)
    .map((m): LoungeMessage => ({ id: m.id, author: toCard(m.author) ?? DELETED, body: m.body, createdAt: m.created_at, hidden: Boolean(m.hidden_at) }));
};
export const postLounge: typeof Mock.postLounge = async (_claimed, body) => value(await call<string>('/lounge', { body: { body } }));
export const hideLounge: typeof Mock.hideLounge = async (_claimed, msgId, hidden) => done(await call(`/lounge/${id(msgId)}/hide`, { body: { hidden } }));

export const reportMessage: typeof Mock.reportMessage = async (_claimed, input) =>
  done(await call('/chat-reports', { body: { lounge: input.loungeMessageId ?? null, direct: input.directMessageId ?? null, reason: input.reason, note: input.note ?? '' } }));

export const chatReportQueue: typeof Mock.chatReportQueue = async () =>
  (await quiet<(Omit<ChatReportItem, 'author'> & { author: CardRow | null })[]>('/chat-reports', [])).map((i) => ({ ...i, author: toCard(i.author) }));

export const resolveChatReport: typeof Mock.resolveChatReport = async (_claimed, item, action) =>
  value(await call<number>('/chat-reports/resolve', { body: { lounge: item.loungeMessageId, direct: item.directMessageId, action } }));

// Projects, casting calls, jobs, applications and films (piece 6) -------------------------------------------------

export {
  getProjectDetail, requestToJoin, answerJoinRequest, withdrawJoinRequest, leaveProject, postingAccess, listCastingCalls, getCastingCall,
  saveCastingCall, listJobs, getJob, saveJob, apply, listApplications, setApplicationStatus, setListingFeatured, listSavedListings,
  toggleSavedListing, listMyApplications, listMyPostings, deleteListing,
} from './cloudflareListings';
export * from './cloudflareFilms';

// Calls the screens make without waiting: these must answer, never refuse --------------------------------------------

export const resetDemoCollab: typeof Mock.resetDemoCollab = () => {};
