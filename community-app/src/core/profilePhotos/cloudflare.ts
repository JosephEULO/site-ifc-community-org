/** Profile photos' calls to the data service (community-app/modules/profile_photos/worker/routes.js). */
import { call } from '../api/cloudflareClient';
import { still, type PictureJson } from '../api/supabaseApi';
import type * as Mock from './mock';
import { NO_PHOTOS, type PhotoReportItem, type ProfilePhoto, type ProfilePhotos } from './types';

const BASE = '/m/profile-photos';
const photoAt = (id: string) => `${BASE}/photos/${encodeURIComponent(id)}`;
type Answer<T> = Awaited<ReturnType<typeof call<T>>>;
const written = <T,>(r: Answer<T>) => (r.ok ? { ok: true as const, value: r.value } : { ok: false as const, errors: r.error.errors });
const done = (r: Answer<unknown>) => (r.ok ? { ok: true as const, value: true as const } : { ok: false as const, errors: r.error.errors });

/** A refusal (switched off, no database update yet, not here) shows no Photos section; the rest of the profile stays. */
export const getProfilePhotos: typeof Mock.getProfilePhotos = async (_claimed, memberId) => {
  const r = await call<ProfilePhotos>(`${BASE}/members/${encodeURIComponent(memberId)}`);
  return r.ok && Array.isArray(r.value?.photos) ? r.value : NO_PHOTOS;
};
export const addPhoto: typeof Mock.addPhoto = async (_claimed, { path, collection, description, visibleTo }) =>
  written(await call<ProfilePhoto>(`${BASE}/photos`, { method: 'POST', body: { path, collection, description, visibleTo } }));
export const changePhoto: typeof Mock.changePhoto = async (_claimed, id, details) => written(await call<ProfilePhoto>(photoAt(id), { method: 'PUT', body: details }));
export const setPhotoOrder: typeof Mock.setPhotoOrder = async (_claimed, ids) => done(await call(`${BASE}/order`, { method: 'PUT', body: { ids } }));
export const removePhoto: typeof Mock.removePhoto = async (_claimed, id) => done(await call(photoAt(id), { method: 'DELETE' }));
export const reportPhoto: typeof Mock.reportPhoto = async (_claimed, id, reason, note) => done(await call(`${photoAt(id)}/report`, { method: 'POST', body: { reason, note } }));
export const reviewPhoto: typeof Mock.reviewPhoto = async (_claimed, id, action) => done(await call(`${photoAt(id)}/review`, { method: 'POST', body: { action } }));

type WireItem = Omit<PhotoReportItem, 'owner'> & { owner: Omit<PhotoReportItem['owner'], 'avatar'> & { avatar: PictureJson | null } };
/** Null when the queue can't be read, so the page says so instead of "nothing reported". */
export const getPhotoReports: typeof Mock.getPhotoReports = async () => {
  const r = await call<{ items: WireItem[] }>(`${BASE}/reports`);
  return r.ok ? r.value.items.map((i) => ({ ...i, owner: { ...i.owner, avatar: still(i.owner.avatar, i.owner.displayName) } })) : null;
};
export const resetDemoPhotos: typeof Mock.resetDemoPhotos = () => {};
