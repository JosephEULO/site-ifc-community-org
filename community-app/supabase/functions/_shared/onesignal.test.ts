import { describe, expect, it, vi } from 'vitest';
import { pushUrl, readOneSignalConfig, sendPush } from './onesignal';

const CFG = { appId: '8a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d', apiKey: 'os_v2_app_test' };
const ROW = { id: 1, profileId: 'p-1', heading: 'Indie Film Collective', body: 'New message from Sam', link: '/messages/x' };

describe('push through OneSignal', () => {
  it('targets the member by external id and links inside the site only', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ id: 'n1' }), { status: 200 }));
    expect(await sendPush(f as unknown as typeof fetch, CFG, 'https://site.test,http://localhost:5173', ROW)).toEqual({ outcome: 'sent' });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.onesignal.com/notifications');
    expect((init.headers as Record<string, string>).Authorization).toBe('Key os_v2_app_test');
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ app_id: CFG.appId, target_channel: 'push', include_aliases: { external_id: ['p-1'] }, url: 'https://site.test/messages/x' });
    expect(pushUrl('https://site.test/', '//evil.test')).toBe('https://site.test/notifications');
    expect(pushUrl('https://site.test', 'https://evil.test')).toBe('https://site.test/notifications');
  });
  it('fails quietly when nobody is subscribed, and stops on a bad key', async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ errors: ['All included players are not subscribed'] }), { status: 200 })) as unknown as typeof fetch;
    expect(await sendPush(ok, CFG, 'https://site.test', ROW)).toMatchObject({ outcome: 'failed' });
    const bad = vi.fn(async () => new Response('{}', { status: 403 })) as unknown as typeof fetch;
    expect(await sendPush(bad, CFG, 'https://site.test', ROW)).toMatchObject({ outcome: 'retry', stop: true });
    expect(readOneSignalConfig(() => undefined)).toBeNull();
  });
});
