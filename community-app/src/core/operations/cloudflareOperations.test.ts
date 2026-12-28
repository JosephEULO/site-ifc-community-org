/**
 * The Cloudflare twin of Admin operations against a stand-in data service: support chats, the inbox and settings, the
 * Help page and bug reports (data-worker/src/modules/support.js), and the trash, member invites, page errors, site
 * health, retention and the upkeep (data-worker/src/modules/operations.js). It sends what the data service needs, maps
 * its answers exactly as ./supabaseOperations.ts maps the functions and table reads they replace, and never asks the
 * AI helper.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareOperations';
import { sessionToken, setSessionToken } from '../api/cloudflareClient';
import { DEFAULT_RETENTION } from './types';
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

it('has a twin for every function of the operations door, and nothing that touches Supabase', () => {
  expect(Object.keys(cf).sort()).toEqual([
    'acceptMemberInvite', 'askForPerson', 'cancelMemberInvite', 'closeSupportChat', 'fileBugReport', 'getHelpPage', 'getSiteHealth', 'getSupportChat',
    'getSupportSettings', 'handBackToHelper', 'listBugReports', 'listMemberInvites', 'listMySupportChats', 'listTrash', 'purgeItem', 'reportClientError',
    'resendMemberInvite', 'resetDemoOperations', 'restoreItem', 'runUpkeepNow', 'saveRetentionSettings', 'saveSupportSettings', 'sendSupportMessage',
    'setBugReportStatus', 'startSupportChat', 'supportInbox', 'trashItem',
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

  it('starts a chat, asks the AI helper to answer, and reloads it', async () => {
    script['POST /support/chats'] = { body: CHAT_ID };
    script[`POST /support/chats/${CHAT_ID}/helper`] = { body: { ok: true } };
    withChat();
    expect(await cf.startSupportChat(me, 'It spins forever')).toEqual({ ok: true, value: { ...chat, messages } });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['POST /support/chats', `POST /support/chats/${CHAT_ID}/helper`, `GET /support/chats/${CHAT_ID}`]);
    expect(calls[0]!.body).toEqual({ first_message: 'It spins forever', subject: '' });
    script['POST /support/chats'] = refusal('Write a message first.');
    expect(await cf.startSupportChat(me, ' ')).toEqual({ ok: false, errors: ['Write a message first.'] });
  });

  it('sends a message, asks the helper when it may reply, and reloads', async () => {
    script[`POST /support/chats/${CHAT_ID}/messages`] = { body: { helperMayReply: true } };
    script[`POST /support/chats/${CHAT_ID}/helper`] = { status: 503, body: { error: 'Not connected yet.' } };
    withChat();
    expect(await cf.sendSupportMessage(me, CHAT_ID, 'Still stuck')).toEqual({ ok: true, value: { ...chat, messages } });
    expect(calls[0]!.body).toEqual({ body: 'Still stuck' });
    expect(calls.some((c) => c.url === `/support/chats/${CHAT_ID}/helper`)).toBe(true);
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
    filedByHelper: false, status: 'new', staffNote: '', createdAt: '2026-11-20T11:00:00.000Z', screenshots: [] as string[] };

  it('files a report with the function’s argument names, then reads it back', async () => {
    script['POST /bug-reports'] = { body: BUG };
    script[`GET /bug-reports/${BUG}`] = { body: bugRow };
    expect(await cf.fileBugReport(me, { whatHappened: 'Spinner', whereSeen: 'New post', device: 'iPhone', steps: '' })).toEqual({ ok: true, value: bug });
    expect(calls[0]!.body).toEqual({ what_happened: 'Spinner', where_seen: 'New post', device: 'iPhone', steps: '', conversation: null, screenshot: null, screenshots: [] });
    script[`GET /bug-reports/${BUG}`] = { body: null };
    expect(await cf.fileBugReport(me, { whatHappened: 'Spinner', whereSeen: '', device: '', steps: '' }))
      .toEqual({ ok: false, errors: ['The report was sent, but couldn’t be shown.'] });
    // Screenshots (switch bug_screenshots) go as post-images paths and come back with the report.
    script[`GET /bug-reports/${BUG}`] = { body: { ...bugRow, screenshots: ['p1/shotfile01.webp'] } };
    expect(await cf.fileBugReport(me, { whatHappened: 'Spinner', whereSeen: '', device: '', steps: '', screenshots: ['p1/shotfile01.webp'] })).toMatchObject({ ok: true, value: { screenshots: ['p1/shotfile01.webp'] } });
    expect(calls.at(-2)!.body).toMatchObject({ screenshots: ['p1/shotfile01.webp'] });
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

describe('the trash', () => {
  const ENTRY = '33333333-3333-4333-8333-333333333333';
  const row = { id: ENTRY, kind: 'post', item_id: 'post-1', label: 'Post by Ana Reyes: Hello', note: 'spam', trashed_at: '2026-11-20T12:00:00.000Z',
    purge_after: '2026-12-20T12:00:00.000Z', trasher: { display_name: 'Joey Admin' } };
  const entry = { id: ENTRY, kind: 'post', itemId: 'post-1', label: 'Post by Ana Reyes: Hello', note: 'spam', trashedAt: '2026-11-20T12:00:00.000Z',
    purgeAfter: '2026-12-20T12:00:00.000Z', trashedByName: 'Joey Admin' };

  it('lists the trash mapped like TRASH_SELECT, and answers null when refused', async () => {
    script['GET /trash'] = { body: [row, { ...row, id: 'e2', trasher: null }] };
    expect(await cf.listTrash(me)).toEqual([entry, { ...entry, id: 'e2', trashedByName: null }]);
    script['GET /trash'] = { status: 401, body: { error: 'sign_in_needed' } };
    expect(await cf.listTrash(me)).toBeNull();
  });

  it('moves an item to the trash with trash_item’s argument names, then reads the entry back', async () => {
    script['POST /trash'] = { body: ENTRY };
    script[`GET /trash/${ENTRY}`] = { body: row };
    expect(await cf.trashItem(me, 'post', 'post-1', '  spam  ')).toEqual({ ok: true, value: entry });
    expect(calls[0]!.body).toEqual({ kind: 'post', item: 'post-1', note: 'spam' });
    await cf.trashItem(me, 'post', 'post-1', '   ');
    expect(calls[2]!.body).toEqual({ kind: 'post', item: 'post-1', note: null });
    script['POST /trash'] = refusal('Only the Super Admin can move things to the trash.');
    expect(await cf.trashItem(me, 'post', 'post-1')).toEqual({ ok: false, errors: ['Only the Super Admin can move things to the trash.'] });
  });

  it('restores and deletes for good through their routes', async () => {
    script[`POST /trash/${ENTRY}/restore`] = { body: null };
    script[`POST /trash/${ENTRY}/purge`] = refusal('That isn\'t in the trash any more.');
    expect(await cf.restoreItem(me, ENTRY)).toEqual({ ok: true, value: null });
    expect(await cf.purgeItem(me, ENTRY)).toEqual({ ok: false, errors: ['That isn\'t in the trash any more.'] });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([`POST /trash/${ENTRY}/restore`, `POST /trash/${ENTRY}/purge`]);
  });
});

describe('member invites', () => {
  const inviteRow = (over: Record<string, unknown> = {}) => ({
    profile_id: 'm1', created_at: '2026-11-20T10:00:00.000Z', expires_at: '2999-01-01T00:00:00.000Z', send_count: 0, accepted_at: null, cancelled_at: null,
    member: { display_name: 'Ivy Invited', handle: 'ivyinv' }, ...over,
  });

  it('lists invites with each one’s status, like inviteStatusOf', async () => {
    script['GET /member-invites'] = { body: [
      inviteRow(), inviteRow({ profile_id: 'm2', send_count: 1 }), inviteRow({ profile_id: 'm3', send_count: 1, expires_at: '2020-01-01T00:00:00.000Z' }),
      inviteRow({ profile_id: 'm4', cancelled_at: '2026-11-20T11:00:00.000Z', member: null }), inviteRow({ profile_id: 'm5', accepted_at: '2026-11-20T11:00:00.000Z' }),
    ] };
    const rows = (await cf.listMemberInvites(me))!;
    expect(rows.map((r) => r.status)).toEqual(['waiting', 'sent', 'expired', 'cancelled', 'accepted']);
    expect(rows[0]).toEqual({ memberId: 'm1', name: 'Ivy Invited', handle: 'ivyinv', status: 'waiting', sentCount: 0, createdAt: '2026-11-20T10:00:00.000Z', expiresAt: '2999-01-01T00:00:00.000Z' });
    expect(rows[3]).toMatchObject({ name: 'Member (in the trash)', handle: '' });
    script['GET /member-invites'] = { status: 401, body: { error: 'sign_in_needed' } };
    expect(await cf.listMemberInvites(me)).toBeNull();
  });

  it('sends again and cancels through their routes', async () => {
    script['POST /member-invites/m1/resend'] = { body: null };
    script['POST /member-invites/m1/cancel'] = refusal('There\'s no invite waiting for this member.');
    expect(await cf.resendMemberInvite(me, 'm1')).toEqual({ ok: true, value: null });
    expect(await cf.cancelMemberInvite(me, 'm1')).toEqual({ ok: false, errors: ['There\'s no invite waiting for this member.'] });
  });

  it('opening an invite link keeps the session the data service answers, and says why when it can’t', async () => {
    setSessionToken(null);
    script['POST /member-invites/accept'] = { body: { result: 'ok', token: 'B'.repeat(43), expiresAt: '2026-12-20T00:00:00.000Z' } };
    expect(await cf.acceptMemberInvite('C'.repeat(43))).toEqual({ ok: true, value: null });
    expect(calls[0]!.body).toEqual({ code: 'C'.repeat(43) });
    expect(sessionToken()).toBe('B'.repeat(43));
    script['POST /member-invites/accept'] = refusal('This invite was already used. Sign in instead.');
    expect(await cf.acceptMemberInvite('C'.repeat(43))).toEqual({ ok: false, errors: ['This invite was already used. Sign in instead.'] });
    script['POST /member-invites/accept'] = { body: { result: 'ok' } };
    expect(await cf.acceptMemberInvite('C'.repeat(43))).toEqual({ ok: false, errors: ['You couldn’t be signed in just now. Try the link again in a minute.'] });
  });
});

describe('page errors, site health, retention and the upkeep', () => {
  it('sends a page error with report_client_error’s argument names and never throws', async () => {
    script['POST /client-errors'] = { body: null };
    await expect(cf.reportClientError({ message: 'Boom', page: '/feed', appVersion: '1.2.3' })).resolves.toBeUndefined();
    expect(calls[0]!.body).toEqual({ message: 'Boom', stack: null, page: '/feed', browser: null, app_version: '1.2.3' });
    script['POST /client-errors'] = { status: 500, body: { error: 'server_error' } };
    await expect(cf.reportClientError({ message: 'Boom' })).resolves.toBeUndefined();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    await expect(cf.reportClientError({ message: 'Boom' })).resolves.toBeUndefined();
  });

  it('reads site health like toSiteHealth, and null when refused', async () => {
    script['GET /site-health'] = { body: {
      errors24h: 60, emailsWaiting: 2, emailsFailed7d: 1, lastBackupAt: null, lastUpkeepAt: '2026-11-20T03:00:00.000Z', labWaiting: 1, reportsOpen: 0, bugsOpen: 3,
      supportWaiting: 1, trashItems: 4, stripeConnected: false, helperOn: true, alerts: ['60 errors reported in the last day.'],
      retention: { notifications_read_days: 30, notifications_unread_days: 365, emails_days: 90, support_days: 365, bug_reports_days: 365, client_errors_days: 30, stripe_events_days: 400, audit_days: null, updated_at: 'x' },
      recentErrors: [{ id: 7, message: 'Boom', page: '/x', times: 60, firstAt: 'a', lastAt: 'b', appVersion: null }],
      upkeepRuns: [{ at: 'c', byHand: true, removed: { trash: 1 } }], aiUsage: [{ day: '2026-11-19', calls: 3, inputTokens: 100, outputTokens: 50 }],
    } };
    const h = (await cf.getSiteHealth(me))!;
    expect(h.errors24h).toBe(60);
    expect(h.retention).toEqual({ ...DEFAULT_RETENTION, notificationsReadDays: 30 });
    expect(h.recentErrors).toEqual([{ id: '7', message: 'Boom', page: '/x', times: 60, firstAt: 'a', lastAt: 'b', appVersion: null }]);
    expect(h.upkeepRuns).toEqual([{ at: 'c', byHand: true, removed: { trash: 1 } }]);
    expect(h.helperOn).toBe(true);
    script['GET /site-health'] = refusal('Only the Super Admin sees site health.');
    expect(await cf.getSiteHealth(me)).toBeNull();
  });

  it('saves the retention settings and reads them back', async () => {
    script['POST /retention'] = { body: null };
    script['GET /retention'] = { body: { id: 1, notifications_read_days: 90, notifications_unread_days: 365, emails_days: 30, support_days: 365, bug_reports_days: 365, client_errors_days: 30, stripe_events_days: 400, audit_days: 400 } };
    expect(await cf.saveRetentionSettings(me, { emailsDays: 30, auditDays: 400 })).toEqual({ ok: true, value: { ...DEFAULT_RETENTION, emailsDays: 30, auditDays: 400 } });
    expect(calls[0]!.body).toEqual({ settings: { emailsDays: 30, auditDays: 400 } });
    script['POST /retention'] = refusal('One of those numbers is outside what\'s allowed.');
    expect(await cf.saveRetentionSettings(me, { emailsDays: 1 })).toEqual({ ok: false, errors: ['One of those numbers is outside what\'s allowed.'] });
  });

  it('runs the upkeep and answers what it removed', async () => {
    script['POST /upkeep/run'] = { body: { trash: 1, emails: 2 } };
    expect(await cf.runUpkeepNow(me)).toEqual({ ok: true, value: { trash: 1, emails: 2 } });
    script['POST /upkeep/run'] = refusal('Only the Super Admin runs the upkeep.');
    expect(await cf.runUpkeepNow(me)).toEqual({ ok: false, errors: ['Only the Super Admin runs the upkeep.'] });
  });
});
