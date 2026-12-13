/**
 * Piece 11 of the move to Cloudflare: media against a stand-in data service and media Worker. Uploads and private links
 * carry the data-service session to the media Worker; picture saves and the video link check go to the data service
 * and are shaped the way supabaseApi.ts shaped the Supabase rows.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cf from './cloudflareMedia';
import { setSessionToken } from './cloudflareClient';
import { UploadError } from '../media/upload';
import type { Viewer } from '../types';
import { useViewAsStore } from '../viewAs';

const TOKEN = 'T'.repeat(43);
const ME = '11111111-2222-4333-8444-555555555555';
const SPACE = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
type Answer = { status?: number; body: unknown };
let calls: { url: string; method: string; body: unknown; headers: Record<string, string> }[] = [];
let script: Record<string, Answer> = {};
const me = { member: { id: ME, platformRole: 'member' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;

const profileRow = (extra: Record<string, unknown> = {}) => ({
  id: ME, handle: 'anareyes', display_name: 'Ana Reyes', pronouns: null, location: '', bio: '', avatar: null, banner: null, platform_role: 'member',
  tier: 'community', open_to_collaborate: false, created_at: '2026-11-01T00:00:00.000Z', show_avatar: true, profile_roles: [], links: [], portfolio: {},
  layout: {}, skills: [], card_order: {}, ...extra,
});
const spaceRow = (extra: Record<string, unknown> = {}) => ({
  id: SPACE, slug: 'club', name: 'Club', tagline: '', description: '', visibility: 'public', accent: 'tungsten', cover: null, icon: null, kind: 'group',
  banner_shade: 35, show_avatar: true, space_moderators: [], space_modules: [], ...extra,
});

beforeEach(() => {
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  vi.stubEnv('VITE_MEDIA_BACKEND', 'r2');
  vi.stubEnv('VITE_MEDIA_URL', 'https://media.test');
  calls = [];
  script = {};
  setSessionToken(TOKEN);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    let body: unknown = init.body;
    if (typeof init.body === 'string') { try { body = JSON.parse(init.body); } catch { /* keep the text */ } }
    calls.push({ url, method, body, headers });
    const key = Object.keys(script).sort((a, b) => b.length - a.length).find((k) => `${method} ${url}`.startsWith(k));
    const a = key ? script[key]! : { status: 404, body: { error: 'not_found' } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); setSessionToken(null); });

const refusal = (words: string): Answer => ({ status: 400, body: { error: 'refused', errors: [words] } });
const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'still.png', { type: 'image/png' });

describe('uploads and private links', () => {
  it('sends an image to the media Worker with the data-service session, reading the member’s id once', async () => {
    script['GET https://api.test/viewer'] = { body: { profile: { id: ME } } };
    script['POST https://media.test/upload'] = { body: { bucket: 'post-images', path: `${ME}/abc.webp`, width: 10, height: 10 } };
    script['POST https://media.test/sign'] = { body: { url: 'https://media.test/files/post-images/x?sig=1', expiresAt: Date.now() + 3600_000 } };
    const adapter = cf.uploadAdapterFor({ purpose: 'post' });
    const done = await adapter.upload(png(), {});
    const up = calls.find((c) => c.url === 'https://media.test/upload')!;
    expect(up.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(up.headers['x-upload-path']).toMatch(new RegExp(`^${ME}/post/[A-Za-z0-9]{12,32}\\.png$`));
    expect(done).toMatchObject({ kind: 'image', bucket: 'post-images', path: `${ME}/abc.webp`, url: 'https://media.test/files/post-images/x?sig=1' });
    const signed = calls.find((c) => c.url === 'https://media.test/sign')!;
    expect(signed.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(signed.body).toMatchObject({ bucket: 'post-images', path: `${ME}/abc.webp` });

    script['POST https://media.test/upload'] = { body: { bucket: 'pictures', path: `profile/${ME}/avatar/800/abc.webp`, width: 800, height: 800 } };
    const pic = await cf.uploadAdapterFor({ purpose: 'picture', kind: 'profile', ownerId: ME, slot: 'avatar' }).upload(png(), {});
    expect(pic.url).toBe(`https://media.test/pictures/profile/${ME}/avatar/800/abc.webp`);
    expect(calls.filter((c) => c.url.endsWith('/viewer'))).toHaveLength(1);
  });

  it('answers at once and never throws, refusing uploads in plain words when no media Worker is set up', async () => {
    vi.stubEnv('VITE_MEDIA_URL', '');
    const adapter = cf.uploadAdapterFor({ purpose: 'portfolio' });
    expect(typeof adapter.upload).toBe('function');
    const err = await adapter.upload(png(), {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UploadError);
    expect((err as UploadError).message).toContain('picture uploads');
    expect(calls).toHaveLength(0);
    const cache = cf.getSignedUrlCache();
    expect(cache).toBe(cf.getSignedUrlCache());
    await expect(cache.get('portfolio', `${ME}/nowhere.webp`)).rejects.toThrow('That picture can’t be shown.');
    expect(await cf.signMediaFile('resources', 'r/v1/a.pdf', 300)).toBeNull();
  });

  it('a visitor gets no upload and signs links without a session', async () => {
    setSessionToken(null);
    const err = await cf.uploadAdapterFor({ purpose: 'post' }).upload(png(), {}).catch((e: unknown) => e);
    expect((err as UploadError).message).toBe('Sign in to upload.');
    script['POST https://media.test/sign'] = { body: { url: 'https://media.test/files/portfolio/a?sig=1', expiresAt: Date.now() + 3600_000 } };
    expect(await cf.signMediaFile('portfolio', `${ME}/a.webp`, 300)).toBe('https://media.test/files/portfolio/a?sig=1');
    expect(calls.at(-1)!.headers.authorization).toBeUndefined();
  });

  it('the media Worker’s refusals come back as the upload’s error', async () => {
    script['GET https://api.test/viewer'] = { body: { profile: { id: ME } } };
    script['POST https://media.test/upload'] = { status: 403, body: { error: 'You can’t upload that here.' } };
    const err = await cf.uploadAdapterFor({ purpose: 'poster' }).upload(png(), {}).catch((e: unknown) => e);
    expect((err as UploadError).message).toBe('You can’t upload that here.');
  });
});

describe('video links', () => {
  it('checks with the app first, then with the data service', async () => {
    const bad = await cf.checkVideoLink('https://example.com/watch');
    expect(bad.ok).toBe(false);
    expect(calls).toHaveLength(0);
    script['POST https://api.test/media/video-link'] = { body: { site: 'YouTube' } };
    expect(await cf.checkVideoLink(' https://youtu.be/dQw4w9WgXcQ ')).toEqual({ ok: true, site: 'YouTube' });
    expect(calls.at(-1)!.body).toEqual({ url: 'https://youtu.be/dQw4w9WgXcQ' });
    script['POST https://api.test/media/video-link'] = { body: { site: null } };
    expect((await cf.checkVideoLink('https://youtu.be/dQw4w9WgXcQ')).ok).toBe(false);
    script['POST https://api.test/media/video-link'] = { status: 500, body: { error: 'server_error' } };
    const down = await cf.checkVideoLink('https://youtu.be/dQw4w9WgXcQ');
    expect(down).toEqual({ ok: false, error: expect.stringContaining('couldn’t be checked') });
  });
});

describe('picture saves', () => {
  const choice = { src: 'https://media.test/pictures/profile/p/avatar/800/a.webp', focusX: 50.4, focusY: 40, zoom: 1.234 };

  it('a member picture is saved by path with its framing and comes back as a member', async () => {
    script[`POST https://api.test/profiles/${ME}/picture`] = { body: profileRow({ avatar: { path: 'profile/p/avatar/800/a.webp', focusX: 50, focusY: 40, zoom: 1.23 } }) };
    const r = await cf.setMemberPicture(me, ME, 'avatar', choice);
    expect(calls.at(-1)!.body).toEqual({ slot: 'avatar', picture: { path: 'profile/p/avatar/800/a.webp', focusX: 50, focusY: 40, zoom: 1.23 } });
    expect(r.ok && r.value).toMatchObject({ id: ME, handle: 'anareyes', displayName: 'Ana Reyes' });
    expect(r.ok && r.value.avatar?.src).toBe('https://media.test/pictures/profile/p/avatar/800/a.webp');
    await cf.setMemberPicture(me, ME, 'banner', null);
    expect(calls.at(-1)!.body).toEqual({ slot: 'banner', picture: null });
    script[`POST https://api.test/profiles/${ME}/picture`] = refusal('You can only change your own pictures.');
    expect(await cf.setMemberPicture(me, ME, 'avatar', choice)).toEqual({ ok: false, errors: ['You can only change your own pictures.'] });
  });

  it('a Room banner carries its gradient; its picture doesn’t', async () => {
    script[`POST https://api.test/spaces/${SPACE}/picture`] = { body: spaceRow({ cover: { path: 'space/s/banner/2400/b.webp', focusX: 50, focusY: 40, zoom: 1 }, banner_shade: 51 }) };
    const r = await cf.setSpacePicture(me, SPACE, 'banner', { ...choice, src: 'https://media.test/pictures/space/s/banner/2400/b.webp', zoom: 1, shade: 50.6 });
    expect(calls.at(-1)!.body).toEqual({ slot: 'banner', picture: { path: 'space/s/banner/2400/b.webp', focusX: 50, focusY: 40, zoom: 1 }, shade: 51 });
    expect(r.ok && r.value).toMatchObject({ id: SPACE, name: 'Club', cover: { shade: 51 } });
    await cf.setSpacePicture(me, SPACE, 'avatar', { ...choice, shade: 20 });
    expect(calls.at(-1)!.body).not.toHaveProperty('shade');
    script[`POST https://api.test/spaces/${SPACE}/picture`] = refusal('Only moderators and the super-admin can change this Room’s pictures.');
    expect(await cf.setSpacePicture(me, SPACE, 'banner', null)).toEqual({ ok: false, errors: ['Only moderators and the super-admin can change this Room’s pictures.'] });
  });
});

describe('hooks: challenge scripts and resource files', () => {
  const CHALLENGE = 'cccccccc-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const script_ = () => new File(['%PDF-1.7'], 'My Script.pdf', { type: 'application/pdf' });

  it('uploads a script to the scripts bucket under the member’s folder, and links to it', async () => {
    script['GET https://api.test/viewer'] = { body: { profile: { id: ME } } };
    script['POST https://media.test/file'] = { body: { bucket: 'challenge-scripts', path: 'x', size: 8 } };
    const r = await cf.uploadChallengeScript(CHALLENGE, script_());
    const sent = calls.find((c) => c.url === 'https://media.test/file')!;
    expect(sent.headers['x-upload-bucket']).toBe('challenge-scripts');
    expect(sent.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(sent.headers['x-upload-path']).toMatch(new RegExp(`^${CHALLENGE}/${ME}/[A-Za-z0-9]{12,32}\\.pdf$`));
    expect(r).toEqual({ ok: true, value: { path: sent.headers['x-upload-path'], name: 'My Script.pdf' } });

    script['POST https://media.test/file'] = { status: 403, body: { error: 'You can’t upload that here.' } };
    expect(await cf.uploadChallengeScript(CHALLENGE, script_())).toEqual({ ok: false, errors: ['The script didn’t upload: You can’t upload that here.'] });
    setSessionToken(null);
    expect(await cf.uploadChallengeScript(CHALLENGE, script_())).toEqual({ ok: false, errors: ['Sign in to enter.'] });

    script['POST https://media.test/sign'] = { body: { url: 'https://media.test/files/challenge-scripts/x?sig=1', expiresAt: Date.now() + 300_000 } };
    expect(await cf.challengeScriptLink(`${CHALLENGE}/${ME}/a.pdf`)).toBe('https://media.test/files/challenge-scripts/x?sig=1');
    expect(calls.at(-1)!.body).toEqual({ bucket: 'challenge-scripts', path: `${CHALLENGE}/${ME}/a.pdf`, ttl: 300 });
    expect(await cf.challengeScriptLink('')).toBeNull();
  });

  it('a resource file link names the download, and is null when it can’t be had', async () => {
    script['POST https://media.test/sign'] = { body: { url: 'https://media.test/files/resources/r?sig=1&dl=Budget.xlsx', expiresAt: Date.now() + 300_000 } };
    expect(await cf.resourceFileLink('r1/v1/budget.xlsx', 'Budget.xlsx')).toBe('https://media.test/files/resources/r?sig=1&dl=Budget.xlsx');
    expect(calls.at(-1)!.body).toEqual({ bucket: 'resources', path: 'r1/v1/budget.xlsx', ttl: 300, download: 'Budget.xlsx' });
    script['POST https://media.test/sign'] = { status: 403, body: { error: 'That file can’t be shown.' } };
    expect(await cf.resourceFileLink('r1/v1/budget.xlsx', 'Budget.xlsx')).toBeNull();
  });
});

// View as (Joey, Nov 29: "Do it then"): while a Super Admin views the site as a member level, files are asked for as that level.
describe('View as: private files and uploads', () => {
  afterEach(() => { useViewAsStore.getState().stop(); });

  it('asks for links with the level, and never reuses a link signed before View as', async () => {
    let n = 0;
    script['POST https://media.test/sign'] = { body: { url: 'https://media.test/files/post-images/x?sig=1', expiresAt: Date.now() + 3600_000 } };
    const sign = () => calls.filter((c) => c.url === 'https://media.test/sign');
    await cf.getSignedUrlCache().get('post-images', `${ME}/p${++n}.webp`);
    expect(sign().at(-1)!.headers['x-view-as']).toBeUndefined();
    const before = cf.getSignedUrlCache();
    useViewAsStore.getState().start(ME, 'community');
    const viewing = cf.getSignedUrlCache();
    expect(viewing).not.toBe(before);
    await viewing.get('post-images', `${ME}/p1.webp`);
    expect(sign().length).toBe(2);
    expect(sign().at(-1)!.headers['x-view-as']).toBe('community');
    useViewAsStore.getState().stop();
    expect(cf.getSignedUrlCache()).toBe(before);
  });

  it('one-off links (resource files, scripts) and uploads carry the level; a refused upload says why', async () => {
    useViewAsStore.getState().start(ME, 'talent');
    script['POST https://media.test/sign'] = { status: 403, body: { error: 'That file can’t be shown.' } };
    expect(await cf.resourceFileLink('r1/v1/guide.pdf', 'Guide.pdf')).toBeNull();
    expect(calls.at(-1)!.headers['x-view-as']).toBe('talent');
    script['GET https://api.test/viewer'] = { body: { profile: { id: ME } } };
    script['POST https://media.test/upload'] = { status: 403, body: { error: "You're viewing the site as a member. Exit View as to make changes.", code: 'viewing_as' } };
    const err = await cf.uploadAdapterFor({ purpose: 'post' }).upload(png(), {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UploadError);
    expect((err as UploadError).message).toBe("You're viewing the site as a member. Exit View as to make changes.");
    expect(calls.find((c) => c.url === 'https://media.test/upload')!.headers['x-view-as']).toBe('talent');
    script['POST https://media.test/file'] = { status: 403, body: { error: "You're viewing the site as a member. Exit View as to make changes.", code: 'viewing_as' } };
    const r = await cf.uploadChallengeScript('cccccccc-bbbb-4ccc-8ddd-eeeeeeeeeeee', new File(['%PDF-1.7'], 's.pdf', { type: 'application/pdf' }));
    expect(r.ok).toBe(false);
    expect(calls.at(-1)!.headers['x-view-as']).toBe('talent');
  });
});
