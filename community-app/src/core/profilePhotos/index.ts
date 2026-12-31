/**
 * Photos on a member's profile (kit feature profile_photos, off to start; the owner's "Photos", Dec 31, 2026): one door for the
 * screens. The preview uses ./mock.ts; with VITE_BACKEND=cloudflare the data service answers. No Supabase version (no new
 * Supabase work while the community moves to Cloudflare): there it shows no photos.
 */
import { adminStore } from '../api/adminStore';
import { chooseBackend } from '../api/chooseBackend';
import * as cf from './cloudflare';
import * as mock from './mock';
import { NO_PHOTOS } from './types';

export * from './types';

const no = async () => ({ ok: false as const, errors: [] });
const supabase: typeof mock = {
  getProfilePhotos: async () => NO_PHOTOS,
  addPhoto: no, changePhoto: no, setPhotoOrder: no, removePhoto: no, reportPhoto: no, reviewPhoto: no,
  getPhotoReports: async () => [],
  resetDemoPhotos: () => undefined,
};
const api = chooseBackend(mock, supabase, cf as Partial<typeof mock>);
export const getProfilePhotos = api.getProfilePhotos;
export const addPhoto = api.addPhoto;
export const changePhoto = api.changePhoto;
export const setPhotoOrder = api.setPhotoOrder;
export const removePhoto = api.removePhoto;
export const reportPhoto = api.reportPhoto;
export const getPhotoReports = api.getPhotoReports;
export const reviewPhoto = api.reviewPhoto;
export const resetDemoPhotos = api.resetDemoPhotos;

/** Whether profiles have a Photos section: its own switch. */
export const profilePhotosOn = (): boolean => adminStore.isModuleOn('profile_photos');
