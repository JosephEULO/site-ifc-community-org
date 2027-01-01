/**
 * Photos on a member's profile (kit feature profile_photos, off to start; PHOTOS-001). Who sees which photo is decided by the
 * data service (cloudflare/data/src/modules/profilePhotos.js), never by a screen.
 */
import type { ReportReason } from '../moderation/reports';
import type { MockStill } from '../types';

export const PHOTO_COLLECTIONS = ['headshots', 'stills', 'on_set'] as const;
export type PhotoCollection = (typeof PHOTO_COLLECTIONS)[number];
export const PHOTO_VISIBLE_TO = ['everyone', 'members', 'me'] as const;
export type PhotoVisibleTo = (typeof PHOTO_VISIBLE_TO)[number];

/** The same limits as the data service (modules/profile_photos/worker/routes.js). */
export const MAX_PHOTOS = 40;
export const MAX_PHOTO_DESCRIPTION = 300;

export interface ProfilePhoto {
  id: string;
  /** The file in the private portfolio storage, shown through a signed link. */
  path: string;
  /** Preview only: where the picture is in this browser. */
  src?: string;
  collection: PhotoCollection;
  description: string;
  createdAt: string;
  /** For its member and the team only. */
  visibleTo?: PhotoVisibleTo;
  hidden?: boolean;
}
export interface ProfilePhotos { mine: boolean; limit: number; photos: ProfilePhoto[] }
export const NO_PHOTOS: ProfilePhotos = { mine: false, limit: MAX_PHOTOS, photos: [] };

export interface PhotoDetails { collection: PhotoCollection; description: string; visibleTo: PhotoVisibleTo }
export interface NewPhoto extends PhotoDetails { path: string; src?: string }

export interface PhotoReportItem {
  id: string;
  path: string;
  src?: string;
  description: string;
  collection: PhotoCollection;
  hidden: boolean;
  firstReportedAt: string;
  owner: { id: string; handle: string; displayName: string; avatar: MockStill };
  /** Reporters are never named. */
  reports: { reason: ReportReason; note: string }[];
}
