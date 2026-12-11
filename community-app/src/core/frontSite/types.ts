/**
 * Front site sections (Joey, Nov 18; file 70): one on/off switch for each section of the public front site,
 * www.theindiefilmcollective.org. The front site reads public.front_site_settings itself; a missing key counts as on.
 * The hero and the footer have no switch.
 */
export const FRONT_SITE_SECTIONS = ['about', 'how', 'lab', 'events', 'community', 'preview', 'join'] as const;
export type FrontSiteSection = (typeof FRONT_SITE_SECTIONS)[number];
export type FrontSiteSections = Record<FrontSiteSection, boolean>;

/** Every known section, on unless the saved object says false. Unknown keys are dropped. */
export function readSections(saved: unknown): FrontSiteSections {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  return Object.fromEntries(FRONT_SITE_SECTIONS.map((k) => [k, s[k] !== false])) as FrontSiteSections;
}
