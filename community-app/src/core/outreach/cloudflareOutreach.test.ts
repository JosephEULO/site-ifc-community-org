/**
 * Pieces 9 and 10 of the move to Cloudflare (App-Switch-Map.md): the newsletter, visitors' sign-up, cards, the outside
 * services' settings and push, against a stand-in data service. They send what the data service needs and shape its
 * answers the way supabaseOutreach.ts shaped the database's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareOutreach';
import { setSessionToken } from '../api/cloudflareClient';
import type { Viewer } from '../types';

type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown }[] = [];
let script: Record<string, Answer> = {};
const admin = { member: { id: 'p1', platformRole: 'super_admin' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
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

const refusal = (words: string, status = 400): Answer => ({ status, body: { error: 'refused', errors: [words] } });
const status = { moduleOn: true, keysSaved: true, signupOn: false, memberSubscribers: 3, visitorSubscribers: 1, visitorsWaiting: 0, subscribers: 4, dailyCap: 280,
  sentToday: 0, confirmsToday: 0, confirmCap: 50, waiting: 0, issues: [] };

describe('the Super Admin’s newsletter', () => {
  it('reads the status, or nothing when refused', async () => {
    script['GET /newsletter/admin'] = { body: status };
    expect(await cf.newsletterAdminStatus(admin)).toEqual(status);
    script['GET /newsletter/admin'] = refusal('Only the Super Admin writes and sends the newsletter.');
    expect(await cf.newsletterAdminStatus(admin)).toBeNull();
  });

  it('saves, tests, sends and stops, passing refusals through in the viewer’s words', async () => {
    script['POST /newsletter/drafts'] = { body: status };
    expect(await cf.saveNewsletterDraft(admin, null, 'Nov', 'Hi')).toEqual({ ok: true, value: status });
    expect(calls.at(-1)).toMatchObject({ url: '/newsletter/drafts', method: 'POST', body: { issue: null, subject: 'Nov', body: 'Hi' } });
    for (const [fn, path] of [[cf.deleteNewsletterDraft, '/newsletter/drafts/delete'], [cf.sendNewsletterTest, '/newsletter/test'], [cf.sendNewsletter, '/newsletter/send'], [cf.cancelNewsletter, '/newsletter/cancel']] as const) {
      script[`POST ${path}`] = { body: status };
      expect(await fn(admin, 'i1')).toEqual({ ok: true, value: status });
      expect(calls.at(-1)).toMatchObject({ url: path, body: { issue: 'i1' } });
    }
    script['POST /newsletter/send'] = refusal('Send yourself a test copy first, and send this once it has arrived.');
    expect(await cf.sendNewsletter(admin, 'i1')).toEqual({ ok: false, errors: ['Send yourself a test copy first, and send this once it has arrived.'] });
    script['POST /newsletter/send'] = refusal('Something only the server says.');
    expect(await cf.sendNewsletter(admin, 'i1')).toEqual({ ok: false, errors: ['Something only the server says.'] });
  });

  it('picks cards and reads them back', async () => {
    const card = { kind: 'post', id: 'p9', title: 'Wrap', date: '2026-11-20T00:00:00.000Z', link: '/posts/p9' };
    script['GET /newsletter/cards/choices'] = { body: { posts: [card], events: [] } };
    expect(await cf.newsletterCardChoices(admin)).toEqual({ posts: [card], events: [] });
    script['POST /newsletter/cards'] = { body: { ...status, cards: [card] } };
    expect(await cf.setNewsletterCards(admin, 'i1', [{ kind: 'post', id: 'p9' }])).toEqual({ ok: true, value: [card] });
    expect(calls.at(-1)!.body).toEqual({ issue: 'i1', picks: [{ kind: 'post', id: 'p9' }] });
    script['GET /newsletter/cards'] = { body: { i1: [card] } };
    expect(await cf.newsletterAdminCards(admin)).toEqual({ i1: [card] });
    script['GET /newsletter/cards'] = refusal('Only the Super Admin writes and sends the newsletter.');
    expect(await cf.newsletterAdminCards(admin)).toEqual({});
  });

  it('lists and removes visitors’ addresses', async () => {
    script['GET /newsletter/visitors'] = { body: [{ id: 'v1', email: 'fan@example.org', consentedAt: 'x', confirmedAt: null }] };
    expect((await cf.newsletterVisitors(admin, ' fan '))![0]!.email).toBe('fan@example.org');
    expect(calls.at(-1)!.url).toBe('/newsletter/visitors?search=fan');
    await cf.newsletterVisitors(admin);
    expect(calls.at(-1)!.url).toBe('/newsletter/visitors');
    script['GET /newsletter/visitors'] = refusal('Only the Super Admin writes and sends the newsletter.');
    expect(await cf.newsletterVisitors(admin)).toBeNull();
    script['POST /newsletter/visitors/remove'] = { body: status };
    expect(await cf.removeNewsletterVisitor(admin, 'v1')).toEqual({ ok: true, value: status });
    expect(calls.at(-1)!.body).toEqual({ visitor: 'v1' });
  });

  it('reads and removes newsletter subscribers (NEWS-002)', async () => {
    const totals = { total: 1, fullSignup: 0, newsletterOnly: 1, last7Days: 1, unsubscribed: 0 };
    const page = { rows: [{ key: 'website:7', source: 'website', id: '7', email: 'ada@example.test', joinedAt: 'x', status: 'subscribed', unsubscribedAt: null, origin: 'newsletter_only', cardId: null, sources: ['website'] }],
      totals, page: 2, pages: 2, pageSize: 50, matched: 51, websiteRead: true };
    script['GET /admin/newsletter/subscribers'] = { body: page };
    expect(await cf.newsletterSubscribers(admin, ' ada ', 2)).toEqual(page);
    expect(calls.at(-1)!.url).toBe('/admin/newsletter/subscribers?search=ada&page=2');
    await cf.newsletterSubscribers(admin);
    expect(calls.at(-1)!.url).toBe('/admin/newsletter/subscribers');
    script['GET /admin/newsletter/subscribers'] = { status: 404, body: { error: 'module_off' } };
    expect(await cf.newsletterSubscribers(admin)).toBeNull();
    script['POST /admin/newsletter/subscribers/remove'] = { body: { ok: true, removed: { website: 1, community: 0 } } };
    expect(await cf.removeNewsletterSubscriber(admin, 'website', '7')).toEqual({ ok: true, value: { website: 1, community: 0 } });
    expect(calls.at(-1)!.body).toEqual({ source: 'website', id: '7' });
    script['POST /admin/newsletter/subscribers/remove'] = refusal('That address isn’t on the list any more.', 404);
    expect(await cf.removeNewsletterSubscriber(admin, 'website', '7')).toEqual({ ok: false, errors: ['That address isn’t on the list any more.'] });
  });
});

describe('members and visitors', () => {
  it('a member’s own setting; visitors are never asked', async () => {
    expect(await cf.myNewsletter(visitor)).toEqual({ optIn: false, available: false });
    expect(calls).toHaveLength(0);
    script['GET /newsletter/me'] = { body: { optIn: true, available: true } };
    expect(await cf.myNewsletter(admin)).toEqual({ optIn: true, available: true });
    script['POST /newsletter/me'] = { body: false };
    expect(await cf.setNewsletterOptIn(admin, false)).toEqual({ ok: true, value: false });
    expect(calls.at(-1)!.body).toEqual({ optIn: false });
    script['POST /newsletter/unsubscribe'] = { body: true };
    expect(await cf.unsubscribeNewsletter('t'.repeat(40))).toBe(true);
    script['POST /newsletter/unsubscribe'] = { body: false };
    expect(await cf.unsubscribeNewsletter('nope')).toBe(false);
    script['POST /notices/unsubscribe'] = { body: true };
    expect(await cf.unsubscribeNoticeEmails('t'.repeat(64))).toBe(true);
    expect(calls.at(-1)!.body).toEqual({ token: 't'.repeat(64) });
  });

  it('visitors’ sign-up: the config, the sign-up with its human check and language, and the confirm link', async () => {
    script['GET /newsletter/signup'] = { body: { available: true, humanCheck: true } };
    expect(await cf.newsletterSignupConfig()).toEqual({ available: true, humanCheck: true });
    script['GET /newsletter/signup'] = { status: 500, body: { error: 'server_error' } };
    expect(await cf.newsletterSignupConfig()).toEqual({ available: false, humanCheck: false });
    script['POST /newsletter/signup'] = { body: { ok: true, message: 'Check your inbox for a link to confirm. If it doesn’t come in a few minutes, look in your spam folder.' } };
    const r = await cf.signUpForNewsletter('  fan@example.org ');
    expect(r).toEqual({ ok: true, value: 'Check your inbox for a link to confirm. If it doesn’t come in a few minutes, look in your spam folder.' });
    expect(calls.at(-1)!.body).toMatchObject({ email: 'fan@example.org', lang: 'en' });
    script['POST /newsletter/signup'] = refusal('Too many sign-ups from here. Try again in an hour.', 429);
    expect(await cf.signUpForNewsletter('fan@example.org')).toEqual({ ok: false, errors: ['Too many sign-ups from here. Try again in an hour.'] });
    script['POST /newsletter/confirm'] = { body: true };
    expect(await cf.confirmNewsletterSignup('f'.repeat(64))).toBe(true);
    expect(calls.at(-1)!.body).toEqual({ token: 'f'.repeat(64) });
  });
});

describe('the outside services and push', () => {
  it('reads and saves the settings', async () => {
    const s = { uptimeStatusUrl: null, newsletterDailyCap: 280, newsletterConfirmCap: 50, brevoKeysSaved: true, oneSignalKeysSaved: false };
    script['GET /service-settings'] = { body: s };
    expect(await cf.serviceSettings(admin)).toEqual(s);
    script['POST /service-settings'] = { body: { ...s, newsletterDailyCap: 200 } };
    expect(await cf.saveServiceSettings(admin, { newsletterDailyCap: 200 })).toEqual({ ok: true, value: { ...s, newsletterDailyCap: 200 } });
    expect(calls.at(-1)!.body).toEqual({ settings: { newsletterDailyCap: 200 } });
  });

  it('push: the config, a member’s choice and the counts', async () => {
    expect(await cf.pushConfig(admin)).toEqual({ available: false, appId: null, optIn: false });
    script['GET /push/config'] = { body: { available: true, appId: 'os-1', optIn: true } };
    expect(await cf.pushConfig(admin)).toEqual({ available: true, appId: 'os-1', optIn: true });
    script['POST /push/opt-in'] = refusal("Phone and browser notifications aren't switched on yet.");
    expect((await cf.setPushOptIn(admin, true)).ok).toBe(false);
    script['GET /push/admin'] = { body: { moduleOn: true, keysSaved: true, membersOptedIn: 1, sentToday: 0, failedToday: 0, waiting: 0 } };
    expect((await cf.pushAdminStatus(admin))!.membersOptedIn).toBe(1);
  });
});
