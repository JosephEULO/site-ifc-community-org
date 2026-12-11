/**
 * Milestone 4 through '@/core/api': the same functions on both backends. The mock keeps uploads in this
 * browser; the Supabase versions are checked with a stand-in client.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../../../supabase/tests/fixtures/video-links.json';
import { checkVideoLink, getStreamAdapter, uploadAdapterFor } from '@/core/api';
import * as mock from '@/core/api/mockApi';
import { embedFromUrl } from '@/core/richtext';
import * as live from './supabaseApi';
import { setSupabaseClient } from './supabaseClient';

afterEach(() => { setSupabaseClient(null); vi.unstubAllEnvs(); });

const file = (name: string, type: string) => new File([new Uint8Array(1024)], name, { type });
const ME = '11111111-2222-4333-8444-555555555555';

describe('allowed video and audio sites', () => {
  it('the app accepts exactly the links the database accepts (shared list in supabase/tests/fixtures)', async () => {
    for (const [url, site] of fixture.allowed as [string, string][]) {
      expect(embedFromUrl(url)?.site, url).toBe(site);
      expect(await checkVideoLink(url), url).toEqual({ ok: true, site });
    }
    for (const url of fixture.refused) {
      expect(embedFromUrl(url), url).toBeNull();
      expect((await checkVideoLink(url)).ok, url).toBe(false);
    }
  });

  it('on Supabase, the database must agree too', async () => {
    let answer: string | null = 'YouTube';
    const calls: unknown[] = [];
    setSupabaseClient({ rpc: async (name: string, args: unknown) => { calls.push([name, args]); return { data: answer, error: null }; } } as unknown as SupabaseClient);
    expect(await live.checkVideoLink(' https://youtu.be/dQw4w9WgXcQ ')).toEqual({ ok: true, site: 'YouTube' });
    expect(calls).toEqual([['video_link_site', { url: 'https://youtu.be/dQw4w9WgXcQ' }]]);
    answer = null;
    expect((await live.checkVideoLink('https://youtu.be/dQw4w9WgXcQ')).ok).toBe(false);
    expect(await live.checkVideoLink('https://evil.example/x')).toMatchObject({ ok: false });
    expect(calls).toHaveLength(2); // a link the app already refuses isn't sent
  });
});

describe('uploads on the mock backend', () => {
  it('keep images in this browser and send the Super Admin’s videos to the Stream mock', async () => {
    const adapter = uploadAdapterFor({ purpose: 'post' });
    const image = await adapter.upload(file('still.png', 'image/png'), {});
    expect(image).toMatchObject({ kind: 'image', url: expect.stringMatching(/^blob:/) });
    expect(image.path).toBeUndefined();
    const video = await adapter.upload(file('night.mp4', 'video/mp4'), {});
    expect(video.streamUid).toMatch(/^[a-f0-9]{32}$/);
    expect(getStreamAdapter()).toMatchObject({ connected: false, label: 'Not connected yet: Cloudflare Stream' });
  }, 10000);
});

describe('pictures on the Supabase backend', () => {
  it('are kept by path in the public pictures bucket and shown from their public address', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co');
    const path = `profile/${ME}/avatar/800/abcdefgh12.webp`;
    const url = `https://project.supabase.co/storage/v1/object/public/pictures/${path}`;
    expect(live.pictureSrc({ path, focusX: 50, focusY: 50, zoom: 1 })).toBe(url);
    expect(live.pictureSrc({ url: 'https://cdn.example/b.webp' })).toBe('https://cdn.example/b.webp');
    expect(live.toPictureJson({ src: url, focusX: 40.4, focusY: 50, zoom: 1.234 })).toEqual({ path, focusX: 40, focusY: 50, zoom: 1.23 });

    let sent: unknown;
    const chain = { update: (v: unknown) => { sent = v; return chain; }, eq: () => chain, select: async () => ({ data: [], error: null }) };
    setSupabaseClient({ from: () => chain } as unknown as SupabaseClient);
    expect(await live.setMemberPicture(mock.buildViewer('m-maya'), ME, 'avatar', { src: url, focusX: 50, focusY: 30, zoom: 1.5 }))
      .toEqual({ ok: false, errors: ['You can only change your own pictures.'] }); // the rules filtered it out
    expect(sent).toEqual({ avatar: { path, focusX: 50, focusY: 30, zoom: 1.5 } });
  });
});
