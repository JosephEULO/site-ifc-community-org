/** The front site switches on the real backend (file 70): anyone reads them; the database lets only the Super Admin save. */
import { supabase } from '../api/supabaseClient';
import type { WriteResult } from '../profile/schema';
import type { Viewer } from '../types';
import { readSections, type FrontSiteSections } from './types';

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
