/**
 * The site's own photos that a Super Admin replaced with "Change photo", on the live site: the data service keeps them
 * (cloudflare/data/src/modules/studioPhotos.js), ModuleSync reads them into adminStore, and screens read them from there
 * (getStudioPhotoOverride), exactly as in the preview, which keeps its own in this browser.
 */
import type { MockStill } from '../types';
import { adminStore } from './adminStore';
import { call } from './cloudflareClient';
import type * as Mock from './mockApi';
import { still, toPictureJson, type PictureJson } from './supabaseApi';

/** No description: the photo is a backdrop, and the built-in photo's words don't fit another picture. */
const shown = (picture: PictureJson | null): MockStill => still(picture, '', '#2a2416');

/** Counts the saves made here, so a list asked for before a save never puts the old photo back. */
let saves = 0;

/** Reads the replaced photos into the app. Answers whether any changed; a list that can't be read changes nothing. */
export async function syncStudioPhotos(): Promise<boolean> {
  const at = saves;
  const r = await call<{ photos: Record<string, PictureJson> }>('/site/photos');
  if (!r.ok || at !== saves || !r.value?.photos || typeof r.value.photos !== 'object') return false;
  return adminStore.replaceStudioPhotos(Object.fromEntries(Object.entries(r.value.photos).map(([id, p]) => [id, shown(p)])));
}

export const setStudioPhoto: typeof Mock.setStudioPhoto = async (_claimed, id, _label, picture) => {
  saves += 1;
  const r = await call<{ picture: PictureJson | null }>(`/site/photos/${encodeURIComponent(id)}`, { body: { picture: picture ? toPictureJson(picture) : null } });
  saves += 1;
  if (!r.ok) return { ok: false, errors: r.error.errors };
  const value = shown(r.value.picture);
  adminStore.setHomeImage(`studio:${id}`, value);
  return { ok: true, value };
};
