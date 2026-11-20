/**
 * Switch rehearsal, who's online: the app's presence twin (watchOnlineOnDataService, the function '@/core/community'
 * uses with VITE_BACKEND=cloudflare) against the real presence Durable Object, which Miniflare runs inside the local
 * data service. Plain Node, because jsdom's Event can't be dispatched by Node's WebSocket.
 *
 *   npx vitest run --config src/rehearsal/vitest.rehearsal.config.ts       (REHEARSAL_SEED and VITE_DATA_URL set)
 * Skipped without REHEARSAL_SEED, and in the jsdom app project (where it would hit the Event problem).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { SocketLike } from '@/core/community/presenceSocket';

const SEED_PATH = process.env.REHEARSAL_SEED;
const seed = SEED_PATH ? JSON.parse(readFileSync(SEED_PATH, 'utf8')) as { url: string; spaceId: string; people: Record<'ana' | 'ben' | 'mod', { id: string; token: string }> } : null;

describe.skipIf(!seed || typeof window !== 'undefined')('switch rehearsal: who’s online on the data service', () => {
  it('a signed-in member who shows online sees themself, and a second member sees both', async () => {
    vi.stubEnv('VITE_DATA_URL', seed!.url);
    const { watchOnlineOnDataService, dataPresenceUrl } = await import('@/core/community/cloudflarePresence');
    expect(dataPresenceUrl()).toBe(seed!.url.replace(/^http/, 'ws') + '/presence');
    // In a browser the token comes from localStorage (cloudflareClient's sessionToken), and the browser sends the page's
    // Origin, which the data service checks against ALLOWED_ORIGINS. Node does neither, so both are passed in here.
    const open = (u: string, protocols: string[]) =>
      new (WebSocket as unknown as new (u: string, o: unknown) => SocketLike)(u, { protocols, headers: { Origin: 'http://localhost:5173' } });
    const stops: (() => void)[] = [];
    const watch = (who: 'ana' | 'ben', until: (ids: Set<string>) => boolean) => new Promise<Set<string> | 'timeout'>((resolve) => {
      const timer = setTimeout(() => resolve('timeout'), 8000);
      stops.push(watchOnlineOnDataService({ open, token: async () => seed!.people[who].token, fallback: () => { resolve('timeout'); return () => {}; } })(
        seed!.people[who].id, true, (ids) => { if (until(ids)) { clearTimeout(timer); resolve(ids); } }));
    });
    const ana = seed!.people.ana.id;
    const ben = seed!.people.ben.id;
    const first = await watch('ana', (ids) => ids.has(ana));
    expect(first, 'Ana sees herself online').not.toBe('timeout');
    const both = await Promise.all([watch('ana', (ids) => ids.has(ana) && ids.has(ben)), watch('ben', (ids) => ids.has(ana) && ids.has(ben))]);
    stops.forEach((stop) => stop());
    expect(both.every((x) => x !== 'timeout'), 'both see each other').toBe(true);
  }, 30_000);

  // The media Worker's upload and read checks in "data" mode (MEDIA_AUTH=data): its own checker against the real
  // /media/can-upload and /media/can-read. The files themselves go to R2 through the media Worker, which isn't run here.
  it('media checks: who may upload and read, as the media Worker asks the data service', async () => {
    const { checkerFor } = await import('../../cloudflare/media/src/checks');
    const checker = checkerFor({ MEDIA_AUTH: 'data', DATA_URL: seed!.url } as unknown as Parameters<typeof checkerFor>[0], fetch);
    expect(checker.mode).toBe('data');
    const { ana, ben, mod } = seed!.people;
    const { spaceId } = seed!;
    expect(await checker.upload(ana.token, `${ana.id}/post/abcdefgh12.webp`), 'Ana’s own post image').toEqual({ userId: ana.id, allowed: true });
    expect((await checker.upload(ana.token, `${ben.id}/post/abcdefgh12.webp`)).allowed, 'not in someone else’s folder').toBe(false);
    expect(await checker.upload(null, `${ana.id}/post/abcdefgh12.webp`), 'a visitor').toEqual({ userId: null, allowed: false });
    expect((await checker.upload(ana.token, `${ana.id}/picture/profile/${ana.id}/avatar/abcdefgh12.webp`)).allowed, 'her own avatar').toBe(true);
    expect((await checker.upload(ana.token, `${ana.id}/picture/space/${spaceId}/banner/abcdefgh12.webp`)).allowed, 'not a Space banner').toBe(false);
    expect((await checker.upload(mod.token, `${mod.id}/picture/space/${spaceId}/banner/abcdefgh12.webp`)).allowed, 'the Space’s moderator may').toBe(true);
    expect(typeof (await checker.read(ana.token, 'post-images', `${ana.id}/abcdefgh12.webp`)), 'a read check answers yes or no').toBe('boolean');
  });
});
