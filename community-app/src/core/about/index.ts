/**
 * The About text on Spaces, Events and Projects (Joey, 2026-11-12): one set of limits, shared by the
 * editor, the mock API and the live adapter. The database checks the same limits again
 * (20261112101000_rich_text.sql, 20261112101500_page_admin.sql).
 */
import { t } from '@/core/i18n';
import { normalizeRichText, richTextLength } from '../richtext';
import type { WriteResult } from '../profile/schema';

/** A page with an About text and an Admin tab or section. */
export type PageOwner = { kind: 'space'; id: string } | { kind: 'event'; id: string } | { kind: 'project'; id: string };
export type PageKind = PageOwner['kind'];

interface AboutLimit {
  /** Visible characters (links and marks don't count). */
  min: number;
  max: number;
  /** Characters as stored, marks included. */
  stored: number;
  message: string;
}

export const ABOUT_LIMITS: Record<PageKind, AboutLimit> = {
  space: { min: 10, max: 600, stored: 1800, get message() { return t('core:About.space'); } },
  event: { min: 0, max: 2000, stored: 6000, get message() { return t('core:About.long'); } },
  project: { min: 0, max: 2000, stored: 6000, get message() { return t('core:About.long'); } },
};

/** Cleans an About text and checks it against its page's limits. */
export function checkAbout(kind: PageKind, raw: string): WriteResult<string> {
  const limit = ABOUT_LIMITS[kind];
  const value = normalizeRichText(raw);
  const length = richTextLength(value);
  if (length < limit.min || length > limit.max || value.length > limit.stored) return { ok: false, errors: [limit.message] };
  return { ok: true, value };
}

/** Pages that draw their own picture over the banner, and so have the switch. */
export const HAS_PICTURE_OVER_BANNER: Record<PageKind, boolean> = { space: true, event: true, project: false };
