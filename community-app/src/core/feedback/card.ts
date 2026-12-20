/**
 * The Send Feedback card (switch feedback_card, FEEDBACK-001; starts off). One card for a bug, an idea or a question:
 * a bug is filed as a bug report, an idea on the ideas board and a question as a support chat that asks for a person,
 * so the team sees each where it sees them today. The page (a path), the member's sign-in email (read by the data
 * service from their session, never sent from here) and a few recent browser errors go with it, for the team only.
 */
import { create } from 'zustand';
import { adminStore } from '../api/adminStore';
import { buildViewer } from '../api/mockApi';
import { chooseBackend } from '../api/chooseBackend';
import { call } from '../api/cloudflareClient';
import { uploadAdapterFor } from '../api';
import { canModerate, isSuperAdmin } from '../permissions';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { recentErrors, redactLine } from './recentErrors';
import { addCardItem } from './mockFeedback';
import * as ops from '../operations/mockOperations';

export const FEEDBACK_TYPES = ['bug', 'idea', 'question'] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];
export const MAX_FEEDBACK_CHARS = 2000;
export const MAX_SHOT_BYTES = 3 * 1024 * 1024;
export const SHOT_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const SHOT_ACCEPT = SHOT_TYPES.join(',');

export interface FeedbackShot { path: string; mime: string; size: number; name: string }
export interface FeedbackInput { type: FeedbackType; message: string; page: string; errors: string[]; screenshot: FeedbackShot | null }
/** email is null for moderators: the sign-in email is shown to the Super Admin only. */
export interface FeedbackContext { page: string; email: string | null; errors: string[]; screenshot: { bucket: 'post-images'; path: string } | null; createdAt: string }

/** Whether the card is on (a missing switch reads off: MODULES_OFF_BY_DEFAULT). */
export const feedbackCardOn = () => adminStore.isModuleOn('feedback_card');

/** Whether a picked file can be the screenshot: 'type', 'size' or null when it can. */
export function shotProblem(file: Pick<File, 'type' | 'size'>): 'type' | 'size' | null {
  if (!SHOT_TYPES.includes(file.type)) return 'type';
  if (file.size <= 0 || file.size > MAX_SHOT_BYTES) return 'size';
  return null;
}

/** The page the member is on, as a path only (no query string or fragment, which can carry tokens). */
export function currentPage(): string {
  if (typeof window === 'undefined') return '';
  return redactLine(window.location.pathname).slice(0, 300);
}

// The preview --------------------------------------------------------------------------------------------------------
const LATENCY_MS = import.meta.env.MODE === 'test' ? 0 : 80;
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(v), LATENCY_MS));
let demo: { kind: FeedbackType; id: string; memberId: string; input: FeedbackInput; at: string }[] = [];
export const demoFeedbackCard = () => demo;
export function resetDemoFeedbackCard(): void { demo = []; }

const mock = {
  async sendFeedback(claimed: Viewer, input: FeedbackInput): Promise<WriteResult<{ kind: FeedbackType; id: string }>> {
    const v = buildViewer(claimed.member?.id ?? null);
    if (!v.member) return delay({ ok: false, errors: ['Sign in to send feedback.'] });
    if (!feedbackCardOn()) return delay({ ok: false, errors: ['This feature is switched off right now.'] });
    if (!FEEDBACK_TYPES.includes(input.type)) return delay({ ok: false, errors: ['Choose Bug, Idea or Question.'] });
    const message = input.message.trim();
    if (!message) return delay({ ok: false, errors: ['Write a message first.'] });
    if ([...message].length > MAX_FEEDBACK_CHARS) return delay({ ok: false, errors: ['Keep it to 2,000 characters.'] });
    if (input.screenshot && (!SHOT_TYPES.includes(input.screenshot.mime) || input.screenshot.size > MAX_SHOT_BYTES)) return delay({ ok: false, errors: ['Attach a PNG, JPEG or WebP image up to 3 MB.'] });
    // Filed where the preview's team reads them: the bug and idea lists, and the support chats.
    const shot = input.screenshot ? { bucket: 'post-images' as const, path: input.screenshot.path, name: input.screenshot.name, mime: input.screenshot.mime, size: input.screenshot.size } : null;
    let id: string;
    if (input.type === 'question') {
      const chat = await ops.startSupportChat(claimed, message);
      if (!chat.ok) return chat;
      await ops.askForPerson(claimed, chat.value.id);
      id = chat.value.id;
    } else {
      if (input.type === 'bug') await ops.fileBugReport(claimed, { whatHappened: message, whereSeen: input.page, device: '', steps: '' });
      id = addCardItem(input.type, v.member, message, input.page, shot);
    }
    demo = [{ kind: input.type, id, memberId: v.member.id, input: { ...input, message }, at: new Date().toISOString() }, ...demo];
    return delay({ ok: true, value: { kind: input.type, id } });
  },
  feedbackContext(claimed: Viewer, kind: FeedbackType, id: string): Promise<FeedbackContext | null> {
    const v = buildViewer(claimed.member?.id ?? null);
    if (!canModerate(v)) return delay(null);
    const d = demo.find((x) => x.kind === kind && x.id === id);
    if (!d) return delay(null);
    const who = buildViewer(d.memberId).member;
    // The preview's members have no real address; the outbox uses the same made-up one. Super Admin only, as on the server.
    return delay({ page: d.input.page, email: !isSuperAdmin(v) ? null : who ? `${who.handle}@members.example` : '', errors: d.input.errors, screenshot: d.input.screenshot ? { bucket: 'post-images', path: d.input.screenshot.path } : null, createdAt: d.at });
  },
};

// Cloudflare ---------------------------------------------------------------------------------------------------------
const errs = (e: { errors: string[] }) => ({ ok: false as const, errors: e.errors.length ? e.errors : ['That didn’t send. Try again.'] });
const cf: Partial<typeof mock> = {
  async sendFeedback(_c, input) {
    const r = await call<{ kind: FeedbackType; id: string }>('/feedback/send', { body: { type: input.type, message: input.message, page: input.page, errors: input.errors, screenshot: input.screenshot } });
    return r.ok ? { ok: true, value: r.value } : errs(r.error);
  },
  async feedbackContext(_c, kind, id) {
    const r = await call<{ page: string; email: string | null; errors: string[]; screenshot: FeedbackContext['screenshot']; created_at: string } | null>(`/feedback/context/${kind}/${encodeURIComponent(id)}`);
    if (!r.ok || !r.value) return null;
    return { page: r.value.page, email: r.value.email, errors: r.value.errors ?? [], screenshot: r.value.screenshot, createdAt: r.value.created_at };
  },
};
const live: typeof mock = {
  sendFeedback: async () => ({ ok: false, errors: ['Send Feedback isn’t available here.'] }),
  feedbackContext: async () => null,
};

const api = chooseBackend(mock, live, cf);
export const { sendFeedback, feedbackContext } = api;

/** Puts the picked screenshot up as a private post image of the member's own. */
export async function uploadFeedbackShot(file: File): Promise<WriteResult<FeedbackShot>> {
  const problem = shotProblem(file);
  if (problem) return { ok: false, errors: [problem] };
  try {
    const up = await uploadAdapterFor({ purpose: 'post' }).upload(file, {});
    return { ok: true, value: { path: up.path ?? up.url, mime: file.type, size: file.size, name: file.name.slice(0, 160) } };
  } catch (e) {
    return { ok: false, errors: [e instanceof Error ? e.message : String(e)] };
  }
}

/** What goes with a card, gathered when it is sent. */
export const cardContext = () => ({ page: currentPage(), errors: recentErrors() });

/** Opening and closing the card from anywhere: open('bug'), open('idea'), open('question'). */
interface CardState { open: boolean; type: FeedbackType; onClose: (() => void) | null; show: (type: FeedbackType, onClose?: () => void) => void; hide: () => void }
export const useFeedbackCard = create<CardState>((set, get) => ({
  open: false, type: 'bug', onClose: null,
  show: (type, onClose) => set({ open: true, type, onClose: onClose ?? null }),
  hide: () => { const cb = get().onClose; set({ open: false, onClose: null }); cb?.(); },
}));
export const openFeedbackCard = (type: FeedbackType, onClose?: () => void) => useFeedbackCard.getState().show(type, onClose);
