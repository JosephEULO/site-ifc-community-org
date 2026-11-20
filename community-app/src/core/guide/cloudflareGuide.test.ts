/**
 * Piece 9 of the move to Cloudflare (App-Switch-Map.md): the AI guides, guide chats and the support helper's reply,
 * against a stand-in data service. They send what the data service needs and shape its answers as supabaseGuide.ts did.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareGuide';
import { askGuideToAnswer, askSupportHelper, guideChatStatus, myGuideChats } from './cloudflareGuideChat';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: 'p1', platformRole: 'super_admin' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
const visitor: Viewer = { member: null, spaceIds: [], labApplication: 'not_applied' };

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  calls = [];
  script = {};
  setSessionToken('A'.repeat(43));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.test', '');
    const method = init.method ?? 'GET';
    calls.push({ url: path, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const key = Object.keys(script).sort((a, b) => b.length - a.length).find((k) => `${method} ${path}`.startsWith(k));
    const a = key ? script[key]! : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const refusal = (words: string): Answer => ({ status: 400, body: { error: 'refused', errors: [words] } });
const settingsRow = {
  guide_on: false, daily_post_cap: 20, daily_message_cap: 20, daily_email_cap: 50, member_message_week_cap: 1, member_email_week_cap: 1, member_email_month_cap: 3,
  emails_on: true, monthly_spend_limit_usd: 20, model: 'claude-haiku-5-5', site_url: 'https://community.example', updated_at: null, chat_daily_limit: 20, chat_retention_days: 365,
};
const overview = { settings: settingsRow, guide: { id: 'g1' }, spaceIds: [], today: { posts: 1, messages: 0, emails: 0, chats: 2 }, queued: 3, spendThisMonth: 0.42 };

describe('Admin, AI guide', () => {
  it('reads the overview and saves the shared settings, checking them first', async () => {
    script['GET /guide/overview'] = { body: overview };
    const o = await cf.guideOverview(me);
    expect(o).toEqual({
      settings: { guideOn: false, dailyPostCap: 20, dailyMessageCap: 20, dailyEmailCap: 50, memberMessageWeekCap: 1, memberEmailWeekCap: 1, memberEmailMonthCap: 3,
        emailsOn: true, monthlySpendLimitUsd: 20, chatDailyLimit: 20, chatRetentionDays: 365, siteUrl: 'https://community.example' },
      today: { posts: 1, messages: 0, emails: 0, chats: 2 }, queued: 3, spendThisMonth: 0.42,
    });
    script['GET /guide/overview'] = refusal('Only the Super Admin sees the guide\'s settings.');
    expect(await cf.guideOverview(me)).toBeNull();

    const bad = await cf.saveGuideSettings(me, { dailyPostCap: 9999 });
    expect(bad.ok).toBe(false);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    script['POST /guide/settings'] = refusal('The guide never acts in Indie Film Lab.');
    expect(await cf.saveGuideSettings(me, { guideOn: true })).toEqual({ ok: false, errors: ['The guide never acts in Indie Film Lab.'] });
    expect(calls.at(-1)).toEqual({ url: '/guide/settings', method: 'POST', body: { settings: { guideOn: true } } });
    script['POST /guide/settings'] = { body: null };
    script['GET /guide/overview'] = { body: overview };
    const saved = await cf.saveGuideSettings(me, { guideOn: true });
    expect(saved.ok && saved.value.queued).toBe(3);
  });

  it('lists, makes and changes guides, and reads the log', async () => {
    script['GET /guides'] = { body: [{ id: 'g1', profileId: 'a1', isDefault: true, name: 'Reel Guide', handle: 'reelguide', avatar: { url: 'https://x.test/a.webp' }, bio: '', live: false, today: { posts: 0, messages: 0, chats: 0 } }] };
    const list = await cf.listGuides(me);
    expect(list![0]).toMatchObject({ id: 'g1', name: 'Reel Guide', avatar: { alt: 'Reel Guide', src: 'https://x.test/a.webp' } });
    script['GET /guides'] = refusal('Only the Super Admin sees the guides.');
    expect(await cf.listGuides(me)).toBeNull();

    expect((await cf.saveGuide(me, null, { name: 'X' })).ok).toBe(false);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    script['POST /guides'] = { body: 'g2' };
    expect(await cf.saveGuide(me, null, { name: 'Scene Partner' })).toEqual({ ok: true, value: 'g2' });
    expect(calls.at(-1)!.body).toEqual({ guide: null, settings: { name: 'Scene Partner' } });
    script['POST /guides'] = refusal('That guide isn\'t here.');
    expect(await cf.saveGuide(me, 'g9', { bio: 'Hi' })).toEqual({ ok: false, errors: ['That guide isn\'t here.'] });

    script['GET /guide/log'] = { body: [{ id: 7, at: '2026-11-20T10:00:00.000Z', feature: 'guide', action: 'post', trigger: 'starter', summary: 'What are you shooting?',
      guide: { id: 'g1', name: 'Reel Guide', handle: 'reelguide' }, member: { id: 'p2', handle: 'ana', displayName: 'Ana Reyes', avatar: null } }] };
    const log = await cf.guideLog(me, 25);
    expect(calls.at(-1)!.url).toBe('/guide/log?max=25');
    expect(log![0]).toMatchObject({ id: '7', guideName: 'Reel Guide', trigger: 'starter', member: { handle: 'ana', displayName: 'Ana Reyes', avatar: { alt: 'Ana Reyes' } } });
  });

  it('asks for a note and unsubscribes from guide emails', async () => {
    script['POST /guide/note'] = refusal('This member has turned off emails from the guide.');
    expect(await cf.requestGuideNote(me, 'p2', 'About Friday')).toEqual({ ok: false, errors: ['This member has turned off emails from the guide.'] });
    script['POST /guide/note'] = { body: 12 };
    expect(await cf.requestGuideNote(me, 'p2', 'About Friday')).toEqual({ ok: true, value: true });
    expect(calls.at(-1)!.body).toEqual({ member: 'p2', note: 'About Friday' });
    script['POST /guide/unsubscribe'] = { body: true };
    expect(await cf.unsubscribeGuideEmails('tok')).toBe(true);
    script['POST /guide/unsubscribe'] = { body: false };
    expect(await cf.unsubscribeGuideEmails('nope')).toBe(false);
  });
});

describe('a guide’s page and chats', () => {
  it('reads a guide’s page for members only', async () => {
    expect(await cf.guideProfile(visitor, 'reelguide')).toBeNull();
    expect(calls).toHaveLength(0);
    script['GET /guide/profile/reelguide'] = { body: { profileId: 'a1', guideId: 'g1', handle: 'reelguide', displayName: 'Reel Guide', avatar: null, bio: '', live: true, chatOpen: true, spaces: [], recentPosts: [] } };
    expect(await cf.guideProfile(me, 'reelguide')).toMatchObject({ guideId: 'g1', chatOpen: true, avatar: { alt: 'Reel Guide' } });
    script['GET /guide/profile/reelguide'] = { body: null };
    expect(await cf.guideProfile(me, 'reelguide')).toBeNull();
  });

  it('sends a message, asks for the answer now, and says so when the guide can’t answer yet', async () => {
    script['POST /guide/chat'] = { body: { status: 'limit' } };
    expect(await cf.chatWithGuide(me, 'a1', 'Hi')).toEqual({ ok: true, value: { status: 'limit' } });
    expect(calls.some((c) => c.url === '/guide/chat/answer')).toBe(false);
    script['POST /guide/chat'] = refusal('You blocked this guide. Unblock it in Settings to chat.');
    expect(await cf.chatWithGuide(me, 'a1', 'Hi')).toEqual({ ok: false, errors: ['You blocked this guide. Unblock it in Settings to chat.'] });
    script['POST /guide/chat'] = { body: { status: 'sent', conversationId: 'c1', jobId: 5 } };
    script['POST /guide/chat/answer'] = { body: { outcome: 'done' } };
    expect(await cf.chatWithGuide(me, 'a1', 'Any tips?')).toEqual({ ok: true, value: { status: 'sent', conversationId: 'c1' } });
    expect(calls.at(-2)!.body).toEqual({ guide_profile: 'a1', body: 'Any tips?' });
    expect(calls.at(-1)).toEqual({ url: '/guide/chat/answer', method: 'POST', body: { jobId: 5 } });
    script['POST /guide/chat/answer'] = { status: 503, body: { error: 'Not connected yet: the Claude API (community guide).', connected: false } };
    expect(await cf.chatWithGuide(me, 'a1', 'Any tips?')).toEqual({ ok: true, value: { status: 'sent', conversationId: 'c1', replyNote: 'The guide couldn’t answer just now. It will reply here when it can.' } });
    expect(await askGuideToAnswer(undefined)).toBe(false);
  });

  it('reads the chat status and the member’s guide chats, quietly when they can’t be read', async () => {
    script['GET /guide/chat/status/a1'] = { body: { open: true, usedToday: 2, dailyLimit: 20, overSpendLimit: false } };
    expect(await guideChatStatus('a1')).toEqual({ open: true, usedToday: 2, dailyLimit: 20, overSpendLimit: false });
    expect(await guideChatStatus('zz')).toBeNull();
    script['GET /guide/chats/mine'] = { body: [{ guide: 'Reel Guide', at: '2026-11-20T10:00:00.000Z', from: 'you', body: 'Hi' }] };
    expect(await myGuideChats()).toHaveLength(1);
    script['GET /guide/chats/mine'] = { status: 500, body: { error: 'server_error' } };
    expect(await myGuideChats()).toEqual([]);
  });

  it('asks the support helper to answer and never throws', async () => {
    script['POST /support/chats/s1/helper'] = { body: { answered: true, filedBug: false, handedToPerson: false } };
    await expect(askSupportHelper('s1')).resolves.toBeUndefined();
    expect(calls.at(-1)).toEqual({ url: '/support/chats/s1/helper', method: 'POST', body: {} });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    await expect(askSupportHelper('s1')).resolves.toBeUndefined();
  });
});
