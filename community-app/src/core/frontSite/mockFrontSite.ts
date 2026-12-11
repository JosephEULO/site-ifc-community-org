/** The preview's front site switches, kept in this browser tab. Only the Super Admin can change them, as on the live site. */
import { adminStore } from '../api/adminStore';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { readSections, type FrontSiteSections } from './types';
import { emptyFrontHero, frontHeroChangeDetail, readFrontHero, toStoredFrontHero, type FrontSiteHero } from './hero';

let saved: FrontSiteSections = readSections({});
let savedHero: FrontSiteHero = emptyFrontHero();
export function resetDemoFrontSite() { saved = readSections({}); savedHero = emptyFrontHero(); }

export async function getFrontSiteSections(): Promise<FrontSiteSections> { return { ...saved }; }

export async function saveFrontSiteSections(viewer: Viewer, next: FrontSiteSections): Promise<WriteResult<FrontSiteSections>> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can change the front site.'] };
  const changed = (Object.keys(next) as (keyof FrontSiteSections)[]).filter((k) => next[k] !== saved[k]);
  saved = readSections(next);
  if (changed.length) adminStore.log({ actorId: viewer.member.id, area: 'site', summary: 'Changed the front site sections', detail: changed.map((k) => `${k} ${next[k] ? 'on' : 'off'}`).join(', ') });
  return { ok: true, value: { ...saved } };
}

/** The front site's header (file 71), in the same shape the database keeps. */
export async function getFrontSiteHero(): Promise<FrontSiteHero> { return readFrontHero(toStoredFrontHero(savedHero)); }

export async function saveFrontSiteHero(viewer: Viewer, next: FrontSiteHero): Promise<WriteResult<FrontSiteHero>> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can change the front site.'] };
  const before = savedHero;
  savedHero = readFrontHero(toStoredFrontHero(next));
  if (JSON.stringify(toStoredFrontHero(before)) !== JSON.stringify(toStoredFrontHero(savedHero))) {
    adminStore.log({ actorId: viewer.member.id, area: 'site', summary: 'Changed the front site header', detail: frontHeroChangeDetail(before, savedHero) });
  }
  return { ok: true, value: readFrontHero(toStoredFrontHero(savedHero)) };
}
