/**
 * The Cloudflare twin of support chats, the inbox and settings, the Help page and bug reports, against a stand-in data
 * service. It sends what the data service needs (data-worker/src/modules/support.js), maps its answers exactly as
 * ./supabaseOperations.ts maps the functions and table reads they replace, and never asks the AI helper.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareOperations';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: 'p1', platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as never as Viewer;

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    calls.push({ url: path, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined });
    const a = script[`${init.method ?? 'GET'} ${path}`] ?? { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const refusal = (words: string): Answer => ({ status: 400, body: { error: 'refused', errors: [words] } });
const CHAT_ID = '11111111-1111-4111-8111-111111111111';
const chatRow = (over: Record<string, unknown> = {}) => ({
  id: CHAT_ID, member_id: 'p1', subject: 'Upload stuck', status: 'open', helper_paused: false, wants_person: false,
  created_at: '2026-11-20T10:00:00.000Z', last_message_at: '2026-11-20T10:05:00.000Z', member: { display_name: 'Ana Reyes' }, ...over,
});
const chat = {
  id: CHAT_ID, memberId: 'p1', memberName: 'Ana Reyes', subject: 'Upload stuck', status: 'open', helperPaused: false, wantsPerson: false,
  createdAt: '2026-11-20T10:00:00.000Z', lastMessageAt: '2026-11-20T10:05:00.000Z',
};
const messageRows = [
  { id: 7, author_kind: 'member', body: 'It spins forever', created_at: '2026-11-20T10:00:00.000Z', author: { display_name: 'Ana Reyes' } },
  { id: 9, author_kind: 'helper', body: 'I’ve asked a person', created_at: '2026-11-20T10:05:00.000Z', author: null },
];
const messages = [
  { id: '7', kind: 'member', authorName: 'Ana Reyes', body: 'It spins forever', createdAt: '2026-11-20T10:00:00.000Z' },
  { id: '9', kind: 'helper', authorName: null, body: 'I’ve asked a person', createdAt: '2026-11-20T10:05:00.000Z' },
];
const withChat = () => { script[`GET /support/chats/${CHAT_ID}`] = { body: { chat: chatRow(), messages: messageRows } }; };

it('exports only the support and bug report functions, never touching Supabase', () => {
  expect(Object.keys(cf).sort()).toEqual([
    'askForPerson', 'closeSupportChat', 'fileBugReport', 'getHelpPage', 'getSupportChat', 'getSupportSettings', 'handBackToHelper', 'listBugReports',
    'listMySupportChats', 'saveSupportSettings', 'sendSupportMessage', 'setBugReportStatus', 'startSupportChat', 'supportInbox',
  ]);
});

describe('the Help page and chats', () => {
  it('reads the Help page, with the same fallbacks as help_page on Supabase', async () => {
    script['GET /support/help-page'] = { body: { helpText: 'Billing lives in Settings.', helperName: 'Frame', helperOn: true } };
    expect(await cf.getHelpPage()).toEqual({ helpText: 'Billing lives in Settings.', helperName: 'Frame', helperOn: true });
    script['GET /support/help-page'] = { body: null };
    expect(await cf.getHelpPage()).toEqual({ helpText: '', helperName: 'Support helper', helperOn: false });
  });

  it('lists your chats and reads one with its messages, mapped like the table reads', async () => {
    expect(await cf.listMySupportChats(me)).toEqual([]);
    script['GET /support/chats'] = { body: [chatRow({ member: null })] };
    expect(await cf.listMySupportChats(me)).toEqual([{ ...chat, memberName: 'Member' }]);
    withChat();
    expect(await cf.getSupportChat(me, CHAT_ID)).toEqual({ ...chat, messages });
    script[`GET /support/chats/${CHAT_ID}`] = { body: { chat: null, messages: [] } };
    expect(await cf.getSupportChat(me, CHAT_ID)).toBeNull();
  });

  it('starts a chat and reloads it, without asking the AI helper', async () => {
    script['POST /support/chats'] = { body: CHAT_ID };
    withChat();
    expect(await cf.startSupportChat(me, 'It spins forever')).toEqual({ ok: true, value: { ...chat, messages } });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['POST /support/chats', `GET /support/chats/${CHAT_ID}`]);
    expect(calls[0]!.body).toEqual({ first_message: 'It spins forever', subject: '' });
    script['POST /support/chats'] = refusal('Write a message first.');
    expect(await cf.startSupportChat(me, ' ')).toEqual({ ok: false, errors: ['Write a message first.'] });
  });

  it('sends a message and reloads, even when the helper may reply (it hasn’t moved yet)', async () => {
    script[`POST /support/chats/${CHAT_ID}/messages`] = { body: { helperMayReply: true } };
    withChat();
    expect(await cf.sendSupportMessage(me, CHAT_ID, 'Still stuck')).toEqual({ ok: true, value: { ...chat, messages } });
    expect(calls[0]!.body).toEqual({ body: 'Still stuck' });
    expect(calls.map((c) => c.url).some((u) => /functions|supabase/.test(u))).toBe(false);
    script[`POST /support/chats/${CHAT_ID}/messages`] = refusal('Chat not found.');
    expect(await cf.sendSupportMessage(me, CHAT_ID, 'x')).toEqual({ ok: false, errors: ['Chat not found.'] });
  });

  it('asks for a person, hands back and closes through their routes', async () => {
    withChat();
    script[`POST /support/chats/${CHAT_ID}/ask-for-person`] = { body: null };
    script[`POST /support/chats/${CHAT_ID}/hand-back`] = refusal('Only the support team can do that.');
    script[`POST /support/chats/${CHAT_ID}/close`] = { body: null };
    expect(await cf.askForPerson(me, CHAT_ID)).toEqual({ ok: true, value: { ...chat, messages } });
    expect(await cf.handBackToHelper(me, CHAT_ID)).toEqual({ ok: false, errors: ['Only the support team can do that.'] });
    expect(await cf.closeSupportChat(me, CHAT_ID)).toEqual({ ok: true, value: { ...chat, messages } });
    script[`GET /support/chats/${CHAT_ID}`] = { body: { chat: null, messages: [] } };
    expect(await cf.closeSupportChat(me, CHAT_ID)).toEqual({ ok: false, errors: ['Chat not found.'] });
  });

  it('puts open chats that want a person first in the inbox, and answers null when the data service refuses', async () => {
    script['GET /support/inbox'] = { body: [chatRow({ id: 'a' }), chatRow({ id: 'b', wants_person: true }), chatRow({ id: 'c', wants_person: true, status: 'closed' })] };
    expect((await cf.supportInbox(me))!.map((c) => c.id)).toEqual(['b', 'a', 'c']);
    script['GET /support/inbox'] = { status: 401, body: { error: 'sign_in_needed' } };
    expect(await cf.supportInbox(me)).toBeNull();
  });
});

describe('bug reports and settings', () => {
  const BUG = '22222222-2222-4222-8222-222222222222';
  const bugRow = { id: BUG, reporter_id: 'p1', conversation_id: null, what_happened: 'Spinner', where_seen: 'New post', device: 'iPhone', steps: '', screenshot: null,
    filed_by_helper: false, status: 'new', staff_note: '', created_at: '2026-11-20T11:00:00.000Z', updated_at: '2026-11-20T11:00:00.000Z', reporter: { display_name: 'Ana Reyes' } };
  const bug = { id: BUG, reporterId: 'p1', reporterName: 'Ana Reyes', chatId: null, whatHappened: 'Spinner', whereSeen: 'New post', device: 'iPhone', steps: '',
    filedByHelper: false, status: 'new', staffNote: '', createdAt: '2026-11-20T11:00:00.000Z' };

  it('files a report with the function’s argument names, then reads it back', async () => {
    script['POST /bug-reports'] = { body: BUG };
    script[`GET /bug-reports/${BUG}`] = { body: bugRow };
    expect(await cf.fileBugReport(me, { whatHappened: 'Spinner', whereSeen: 'New post', device: 'iPhone', steps: '' })).toEqual({ ok: true, value: bug });
    expect(calls[0]!.body).toEqual({ what_happened: 'Spinner', where_seen: 'New post', device: 'iPhone', steps: '', conversation: null, screenshot: null });
    script[`GET /bug-reports/${BUG}`] = { body: null };
    expect(await cf.fileBugReport(me, { whatHappened: 'Spinner', whereSeen: '', device: '', steps: '' }))
      .toEqual({ ok: false, errors: ['The report was sent, but couldn’t be shown.'] });
    script['POST /bug-reports'] = refusal('Say what happened.');
    expect(await cf.fileBugReport(me, { whatHappened: '', whereSeen: '', device: '', steps: '' })).toEqual({ ok: false, errors: ['Say what happened.'] });
  });

  it('lists reports and marks one', async () => {
    script['GET /bug-reports'] = { body: [bugRow] };
    expect(await cf.listBugReports(me)).toEqual([bug]);
    script['POST /bug-reports/' + BUG + '/status'] = { body: null };
    script[`GET /bug-reports/${BUG}`] = { body: { ...bugRow, status: 'fixed', staff_note: 'Done' } };
    expect(await cf.setBugReportStatus(me, BUG, 'fixed', 'Done')).toEqual({ ok: true, value: { ...bug, status: 'fixed', staffNote: 'Done' } });
    expect(await cf.setBugReportStatus(me, BUG, 'looking')).toMatchObject({ ok: true });
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([{ status: 'fixed', note: 'Done' }, { status: 'looking', note: null }]);
    script['GET /bug-reports'] = { status: 401, body: { error: 'sign_in_needed' } };
    expect(await cf.listBugReports(me)).toEqual([]);
  });

  it('reads and saves the support settings', async () => {
    const row = { id: true, help_text: 'Help', helper_name: 'Support helper', helper_on: true, model: 'claude-haiku-5-5', daily_reply_cap: 200, monthly_reply_cap: 3000,
      member_daily_cap: 30, updated_at: '2026-11-20T11:00:00.000Z', updated_by: 'p0' };
    const settings = { helpText: 'Help', helperName: 'Support helper', helperOn: true, model: 'claude-haiku-5-5', dailyReplyCap: 200, monthlyReplyCap: 3000, memberDailyCap: 30 };
    script['GET /support/settings'] = { body: null };
    expect(await cf.getSupportSettings(me)).toBeNull();
    script['GET /support/settings'] = { body: row };
    expect(await cf.getSupportSettings(me)).toEqual(settings);
    script['POST /support/settings'] = { body: null };
    expect(await cf.saveSupportSettings(me, { helpText: 'Help' })).toEqual({ ok: true, value: settings });
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ settings: { helpText: 'Help' } });
    script['POST /support/settings'] = refusal('Only the Super Admin changes support settings.');
    expect(await cf.saveSupportSettings(me, { helperOn: false })).toEqual({ ok: false, errors: ['Only the Super Admin changes support settings.'] });
  });
});
