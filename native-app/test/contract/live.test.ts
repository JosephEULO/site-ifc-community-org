/**
 * The app's data calls against the community's real data service (community-app/cloudflare/data), run on this machine in a
 * copy of Cloudflare's runtime with an empty database. Emails are caught, nothing leaves. If a service change would break the
 * app, this fails. Needs `npm ci` in community-app/cloudflare/data first.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_NAME, createLiveApi } from '@/core/api/live';

const { startWorker } = await import('../../../community-app/cloudflare/data/test/helpers.mjs' as string);
interface Mail { to: { email: string }[]; subject: string }
const mail: Mail[] = [];
let w: any; // the service's own test helper has no types
const tokens: Record<string, string | null> = {};
const seen: Headers[] = [];
let over = 0;

const phone = (who: string, n: number) => createLiveApi({
  dataUrl: 'https://data.local/', mediaUrl: 'https://media.local', token: () => tokens[who] ?? null, onSessionOver: () => { over += 1; },
  fetch: (async (url: string, init: RequestInit) => { const headers = new Headers(init.headers); headers.set('cf-connecting-ip', `203.0.113.${n}`); seen.push(headers); return w.mf.dispatchFetch(url, { ...init, headers }); }) as unknown as typeof fetch,
});
const code = (email: string) => /(\d{6})/.exec([...mail].reverse().find((m) => m.to[0]!.email === email)!.subject)![1]!;
const ana = phone('ana', 1), ben = phone('ben', 2);
const good = <T>(r: { ok: true; value: T } | { ok: false; code: string }): T => { if (!r.ok) throw new Error(`refused: ${r.code}`); return r.value; };

async function joinOnTheWebsite(email: string, name: string, n: number) {
  const headers = { 'cf-connecting-ip': `203.0.113.${n}` };
  await w.call('/auth/email/start', { method: 'POST', body: { email }, headers });
  const v = await w.call('/auth/email/verify', { method: 'POST', body: { join: true, email, code: code(email) }, headers });
  expect(v.body.result).toBe('ok');
  await w.db.prepare('update profiles set display_name = ?2 where email = ?1').bind(email, name).run();
}

beforeAll(async () => {
  w = await startWorker({
    bindings: { AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789', BREVO_API_KEY: 'fake', BREVO_SENDER_EMAIL: 'hello@example.test', EMAIL_CODES_PER_DAY: '60' },
    outbound: async (req: Request) => { if (new URL(req.url).hostname === 'api.brevo.com') { mail.push(await req.json() as Mail); return new Response('{"messageId":"x"}', { status: 201 }); } return new Response('blocked in tests', { status: 599 }); },
  });
  await joinOnTheWebsite('ana@example.test', 'Ana Diaz', 11); await joinOnTheWebsite('ben@example.test', 'Ben Ito', 12);
  await w.db.prepare("insert into spaces (id, slug, name, visibility, kind, created_at) values ('5b1f0000-0000-4000-8000-000000000001', 'light', 'Light Room', 'members', 'group', '2026-01-02')").run();
});
afterAll(() => w?.mf.dispose());

describe('signing in from the app', () => {
  it('a member gets a code by email and a session, with no change to the service', async () => {
    for (const [api, who, email] of [[ana, 'ana', 'ana@example.test'], [ben, 'ben', 'ben@example.test']] as const) {
      expect((await api.startCode(` ${email} `)).ok).toBe(true);
      tokens[who] = good(await api.verifyCode(email, code(email)));
      expect((await api.viewer())!.member.name).toBe(who === 'ana' ? 'Ana Diaz' : 'Ben Ito');
    }
    expect(seen.every((h) => h.get('x-ifc-app') === APP_NAME)).toBe(true);
  });
  it('an address with no account is told to join on the website, and none is made', async () => {
    const cy = phone('cy', 3);
    await cy.startCode('cy@example.test');
    const r = await cy.verifyCode('cy@example.test', code('cy@example.test'));
    expect(r.ok).toBe(false); expect(!r.ok && r.message).toMatch(/Join on the website/);
    expect((await w.db.prepare("select count(*) n from profiles where email = 'cy@example.test'").first()).n).toBe(0);
  });
  it('a wrong code is refused in plain words', async () => {
    await ana.startCode('ana@example.test');
    const r = await ana.verifyCode('ana@example.test', code('ana@example.test') === '000000' ? '111111' : '000000');
    expect(!r.ok && r.message).toMatch(/isn’t right/);
  });
  it('the service lists its switches; the app’s own isn’t one of them yet', async () => { const s = await ana.switches(); expect(Object.keys(s).length).toBeGreaterThan(10); expect('native_app' in s).toBe(false); });
});
describe('what the screens do', () => {
  it('posts, reacts and comments', async () => {
    const made = good(await ana.publish('**First** light.', 'members')); expect(made.body).toBe('First light.');
    const post = (await ben.feed()).find((p) => p.id === made.id)!; expect(post.author.name).toBe('Ana Diaz');
    const loved = good(await ben.react(post.id, 'heart')); expect(loved.counts.heart).toBe(1); expect(loved.mine).toEqual(['heart']);
    expect(good(await ben.comment(post.id, 'Beautiful.')).author.name).toBe('Ben Ito');
    expect((await ana.feed()).find((p) => p.id === made.id)!.comments.map((c) => c.body)).toEqual(['Beautiful.']);
  });
  it('joins a Room, posts there, and leaves', async () => {
    const room = (await ana.rooms()).find((r) => r.slug === 'light')!; expect(room.joined).toBe(false);
    good(await ana.setJoined(room.id, true));
    const after = (await ana.rooms()).find((r) => r.id === room.id)!; expect(after.joined).toBe(true); expect(after.memberCount).toBe(1);
    good(await ana.publish('In here.', room.id)); expect((await ana.feed(room.id)).map((p) => p.body)).toEqual(['In here.']);
    good(await ana.setJoined(room.id, false)); expect((await ana.rooms()).find((r) => r.id === room.id)!.joined).toBe(false);
  });
  it('finds a member, writes to them, and the message arrives and is read', async () => {
    const found = (await ana.members('ben')).find((m) => m.name === 'Ben Ito')!; expect((await ana.member(found.id))!.name).toBe('Ben Ito');
    // The service only lets members who share a Room or a connection write first, so the app asks before showing the button.
    expect(await ana.canMessage(found.id)).toBe(false); expect((await ana.send(found.id, 'Hi')).ok).toBe(false);
    const room = (await ana.rooms()).find((r) => r.slug === 'light')!; good(await ana.setJoined(room.id, true)); good(await ben.setJoined(room.id, true));
    expect(await ana.canMessage(found.id)).toBe(true);
    good(await ana.send(found.id, 'Free on Friday?'));
    const talk = (await ben.conversations())[0]!; expect(talk.member.name).toBe('Ana Diaz'); expect(talk.unread).toBe(true); expect(talk.lastFromMe).toBe(false);
    expect((await ben.messages(talk.id)).map((m) => [m.body, m.fromMe])).toEqual([['Free on Friday?', false]]);
    await ben.markRead(talk.id); expect((await ben.conversations())[0]!.unread).toBe(false);
    expect((await ana.conversations())[0]!.lastFromMe).toBe(true);
  });
});
describe('leaving', () => {
  it('signing out ends the session at the service, and the app hears about an ended one', async () => {
    const old = tokens.ben; await ben.signOut(); tokens.ben = old ?? null;
    over = 0; await expect(ben.conversations()).rejects.toThrow(); expect(over).toBeGreaterThan(0);
  });
  it('a late answer about an earlier session does not end the one that came after it', async () => {
    let token = 'first', ended = 0;
    const api = createLiveApi({ dataUrl: 'https://data.local', mediaUrl: '', token: () => token, onSessionOver: () => { ended += 1; }, fetch: (async () => { token = 'second'; return new Response('{"error":"session_expired"}', { status: 401 }); }) as unknown as typeof fetch });
    await expect(api.conversations()).rejects.toThrow(); expect(ended).toBe(0);
  });
  it('trouble at the service is never told as a fact about a member', async () => {
    const answer = (status: number) => createLiveApi({ dataUrl: 'https://data.local', mediaUrl: '', token: () => 't', onSessionOver: () => {}, fetch: (async () => new Response('{}', { status })) as unknown as typeof fetch });
    expect(await answer(404).member('x')).toBeNull(); await expect(answer(500).member('x')).rejects.toThrow(); await expect(answer(500).canMessage('x')).rejects.toThrow();
  });
  it('no connection is said in plain words, not thrown at the reader', async () => {
    const off = createLiveApi({ dataUrl: 'https://data.local', mediaUrl: '', token: () => null, onSessionOver: () => {}, fetch: (async () => { throw new TypeError('x'); }) as unknown as typeof fetch });
    const r = await off.startCode('a@b.co'); expect(!r.ok && r.code).toBe('offline');
  });
});
