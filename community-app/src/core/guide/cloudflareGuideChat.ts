/**
 * The data service's stand-ins for the AI Edge Functions the app called on Supabase (piece 9 of App-Switch-Map.md):
 *   askGuideToAnswer   guide-chat: a member's message to a guide answered now (POST /guide/chat/answer)
 *   askSupportHelper   support-helper: the AI helper's reply in a Support chat (POST /support/chats/:id/helper)
 * and the guide chat reads the Supabase twin read with rpc(): guide_chat_status and my_guide_chats.
 * None of them ever throws: a failure leaves the chat as it is, as the Supabase twins did.
 */
import { call } from '../api/cloudflareClient';

/** Asks for the guide's answer to a stored chat message. True when the data service answered (whatever it decided). */
export async function askGuideToAnswer(jobId: number | undefined): Promise<boolean> {
  if (!jobId) return false;
  const r = await call<{ outcome?: string }>('/guide/chat/answer', { body: { jobId } });
  return r.ok;
}

/**
 * Asks the support helper to answer the member's latest message (it decides whether it may, and steps back with a note
 * for the team when it can't). For cloudflareOperations.ts, after startSupportChat and when sendSupportMessage says
 * helperMayReply. Never throws.
 */
export async function askSupportHelper(conversationId: string): Promise<void> {
  try { await call(`/support/chats/${encodeURIComponent(conversationId)}/helper`, { body: {} }); } catch { /* the chat still has the member's message */ }
}

export interface GuideChatStatusInfo { open: boolean; usedToday: number; dailyLimit: number; overSpendLimit: boolean }

/** public.guide_chat_status: null for visitors and when it can't be read. */
export async function guideChatStatus(guideProfileId: string): Promise<GuideChatStatusInfo | null> {
  const r = await call<GuideChatStatusInfo | null>(`/guide/chat/status/${encodeURIComponent(guideProfileId)}`);
  return r.ok ? r.value : null;
}

export interface GuideChatLine { guide: string; at: string; from: 'you' | 'guide'; body: string }

/** public.my_guide_chats: every message of the member's chats with guides, oldest first ([] when it can't be read). */
export async function myGuideChats(): Promise<GuideChatLine[]> {
  const r = await call<GuideChatLine[]>('/guide/chats/mine');
  return r.ok && Array.isArray(r.value) ? r.value : [];
}
