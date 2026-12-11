/** The front site switches on the real backend (file 70): anyone reads them; the database lets only the Super Admin save. */
import { supabase } from '../api/supabaseClient';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { readSections, type FrontSiteSections } from './types';
import { readFrontHero, toStoredFrontHero, type FrontSiteHero } from './hero';

const KEY = 'front-site';
export function resetDemoFrontSite() { /* nothing to reset on the live site */ }

export async function getFrontSiteSections(): Promise<FrontSiteSections> {
  const { data } = await supabase().from('front_site_settings').select('sections').eq('key', KEY).maybeSingle();
  return readSections((data as { sections?: unknown } | null)?.sections);
}

export async function saveFrontSiteSections(viewer: Viewer, next: FrontSiteSections): Promise<WriteResult<FrontSiteSections>> {
  const sections = readSections(next);
  // The database stamps updated_at and updated_by itself; they're sent too, as the front site's spec has them.
  const { data, error } = await supabase().from('front_site_settings')
    .update({ sections, updated_at: new Date().toISOString(), updated_by: viewer.member?.id ?? null })
    .eq('key', KEY).select('sections');
  if (error || !data?.length) return { ok: false, errors: ['The front site couldn’t be changed. Only the Super Admin can change it.'] };
  return { ok: true, value: readSections((data[0] as { sections: unknown }).sections) };
}

/** The front site's header (file 71). The database checks it the same way and logs the change. */
export async function getFrontSiteHero(): Promise<FrontSiteHero> {
  const { data } = await supabase().from('front_site_settings').select('hero').eq('key', KEY).maybeSingle();
  return readFrontHero((data as { hero?: unknown } | null)?.hero);
}

export async function saveFrontSiteHero(_viewer: Viewer, next: FrontSiteHero): Promise<WriteResult<FrontSiteHero>> {
  const { data, error } = await supabase().from('front_site_settings').update({ hero: toStoredFrontHero(next) }).eq('key', KEY).select('hero');
  if (error) return { ok: false, errors: [error.message || 'The front site header couldn’t be changed.'] };
  if (!data?.length) return { ok: false, errors: ['The front site couldn’t be changed. Only the Super Admin can change it.'] };
  return { ok: true, value: readFrontHero((data[0] as { hero: unknown }).hero) };
}
