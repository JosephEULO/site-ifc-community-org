/** "Change photo" on the site's own photos against a stand-in data service: saved for everyone, and read back. */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { Viewer } from '../types';

const MEDIA = 'https://media.test';
const admin = { member: { id: 'p0', platformRole: 'super_admin' }, spaceIds: [], labApplication: 'not_applied' } as unknown as Viewer;
const path = (id: string, file = 'abcdefgh12.webp') => `site/studio_${id}/banner/2400/${file}`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let calls: { url: string; body: unknown }[] = [];
let answer: (url: string, method: string) => Response | Promise<Response>;
let api: typeof import('./index');
let sync: typeof import('./studioPhotos').syncStudioPhotos;
let store: typeof import('./adminStore').adminStore;

beforeAll(async () => {
  vi.stubEnv('VITE_BACKEND', 'cloudflare');
  vi.stubEnv('VITE_DATA_URL', 'https://api.test');
  vi.stubEnv('VITE_MEDIA_BACKEND', 'r2');
  vi.stubEnv('VITE_MEDIA_URL', MEDIA);
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = input.replace('https://api.test', '');
    calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : undefined });
    return answer(url, init.method ?? 'GET');
  }));
  vi.resetModules();
  api = await import('./index');
  sync = (await import('./studioPhotos')).syncStudioPhotos;
  store = (await import('./adminStore')).adminStore;
});
afterAll(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
beforeEach(() => { calls = []; store.replaceStudioPhotos({}); });

it('shows the photos the Super Admin replaced, and the built-in one for the rest', async () => {
  store.setHomeImage('studio:lab-card', { from: '#000', to: '#000', alt: '', src: 'blob:left-in-this-browser' });
  store.setHomeImage('hero', { from: '#000', to: '#000', alt: 'Home banner' });
  answer = () => json({ photos: { 'home-hero': { path: path('home-hero'), focusX: 20, focusY: 30, zoom: 1 } } });
  expect(await sync()).toBe(true);
  expect(api.getStudioPhotoOverride('home-hero')).toMatchObject({ src: `${MEDIA}/pictures/${path('home-hero')}`, focusX: 20, focusY: 30 });
  expect(api.getStudioPhotoOverride('lab-card')).toBeUndefined();
  expect(store.homeImage('hero')?.alt).toBe('Home banner');
  expect(await sync()).toBe(false);
});

it('keeps what it has when the photos can’t be read', async () => {
  answer = () => json({ photos: { 'home-hero': { path: path('home-hero'), focusX: 50, focusY: 50, zoom: 1 } } });
  await sync();
  answer = () => json({ error: 'busy' }, 500);
  expect(await sync()).toBe(false);
  expect(api.getStudioPhotoOverride('home-hero')?.src).toContain('home-hero');
});

it('saves a new photo by its path, puts the built-in one back, and changes nothing when refused', async () => {
  const src = `${MEDIA}/pictures/${path('home-hero')}`;
  const picture = { path: path('home-hero'), focusX: 50, focusY: 40, zoom: 1 };
  answer = () => json({ id: 'home-hero', picture });
  expect((await api.setStudioPhoto(admin, 'home-hero', 'the Home photo', { src, focusX: 50, focusY: 40, zoom: 1 })).ok).toBe(true);
  expect(calls).toEqual([{ url: '/site/photos/home-hero', body: { picture } }]);
  expect(api.getStudioPhotoOverride('home-hero')?.src).toBe(src);
  answer = () => json({ error: 'forbidden', errors: ['No.'] }, 403);
  expect((await api.setStudioPhoto(admin, 'home-hero', 'the Home photo', null)).ok).toBe(false);
  expect(api.getStudioPhotoOverride('home-hero')?.src).toBe(src);
  answer = () => json({ id: 'home-hero', picture: null });
  expect((await api.setStudioPhoto(admin, 'home-hero', 'the Home photo', null)).ok).toBe(true);
  expect(api.getStudioPhotoOverride('home-hero')).toBeUndefined();
});

it('a list asked for before a save never puts the old photo back', async () => {
  let give!: (r: Response) => void;
  answer = (_url, method) => (method === 'GET' ? new Promise<Response>((done) => { give = done; }) : json({ id: 'home-hero', picture: { path: path('home-hero', 'newphoto12.webp'), focusX: 50, focusY: 50, zoom: 1 } }));
  const reading = sync();
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  await api.setStudioPhoto(admin, 'home-hero', 'the Home photo', { src: `${MEDIA}/pictures/${path('home-hero', 'newphoto12.webp')}`, focusX: 50, focusY: 50, zoom: 1 });
  give(json({ photos: {} }));
  expect(await reading).toBe(false);
  expect(api.getStudioPhotoOverride('home-hero')?.src).toContain('newphoto12');
});
