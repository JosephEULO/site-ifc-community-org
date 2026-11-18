/** The preview's front site switches, kept in this browser tab. Only the Super Admin can change them, as on the live site. */
import { adminStore } from '../api/adminStore';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { readSections, type FrontSiteSections } from './types';

let saved: FrontSiteSections = readSections({});
export function resetDemoFrontSite() { saved = readSections({}); }

export async function getFrontSiteSections(): Promise<FrontSiteSections> { return { ...saved }; }

export async function saveFrontSiteSections(viewer: Viewer, next: FrontSiteSections): Promise<WriteResult<FrontSiteSections>> {
  if (viewer.member?.platformRole !== 'super_admin') return { ok: false, errors: ['Only the Super Admin can change the front site.'] };
  const changed = (Object.keys(next) as (keyof FrontSiteSections)[]).filter((k) => next[k] !== saved[k]);
  saved = readSections(next);
  if (changed.length) adminStore.log({ actorId: viewer.member.id, area: 'site', summary: 'Changed the front site sections', detail: changed.map((k) => `${k} ${next[k] ? 'on' : 'off'}`).join(', ') });
  return { ok: true, value: { ...saved } };
}
