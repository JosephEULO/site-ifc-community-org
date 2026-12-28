/**
 * Profile write rules, shared by forms and the mock API (and the Phase 2 server).
 * Role rules come from the taxonomy's roleSelectionSchema, so they are enforced below the UI.
 */
import { cleanLinks, linkProblems, type ProfileLink } from './links';
import { z } from 'zod';
import { t } from '@/core/i18n';
import { normalizeRichText, richTextLength } from '../richtext';
import { portfolioSections, roleSelectionSchemaFor } from '../taxonomy';
import { embedFromUrl } from '../richtext';
import type { PortfolioEntry } from '../types';

/** Visible characters a bio can hold (formatting marks don't count). The database holds the same line. */
export const BIO_MAX = 2000;

export const HANDLE_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Zod messages worded when a check fails, so they follow the language on screen. */
const say = (key: string) => ({ error: () => t(`core:Profile.${key}`) });

export const basicsSchema = z.object({
  displayName: z.string().trim().min(2, say('name')).max(60, say('nameLong')),
  handle: z.string().trim().min(3, say('handleShort')).max(30, say('handleLong'))
    .regex(HANDLE_PATTERN, say('handlePattern')),
  pronouns: z.string().trim().max(30).optional(),
  /** The profile banner v2's title (migration 0038): optional, up to 40 characters. */
  title: z.string().trim().max(40, say('titleLong')).optional(),
  location: z.string().trim().min(2, say('location')).max(60),
  bio: z.string().transform(normalizeRichText).refine((v) => richTextLength(v) <= BIO_MAX && v.length <= BIO_MAX * 3, say('bioLong')),
  openToCollaborate: z.boolean(),
});

export type ProfileBasics = z.infer<typeof basicsSchema>;

export interface VideoRules {
  /** Super Admins may upload a reel file instead of linking one (Joey, 2026-11-12). */
  allowUpload?: boolean;
  /** Video values already on the profile, which stay valid (a reel a Super Admin uploaded for them). */
  keep?: readonly string[];
}

/** A reel's video: a YouTube or Vimeo link for everyone; Super Admins may also use an uploaded file. */
export function videoValueError(value: string, rules: VideoRules = {}): string | null {
  const v = value.trim();
  if (!v || rules.keep?.includes(v)) return null;
  const embed = embedFromUrl(v);
  if (embed && (embed.provider === 'youtube' || embed.provider === 'vimeo')) return null;
  if (rules.allowUpload && (v.startsWith('blob:') || (embed?.provider === 'file' && embed.media === 'video'))) return null;
  return t('core:Profile.videoLink');
}

/** Every reel video value on a profile, for VideoRules.keep. */
export function videoValues(portfolio: Record<string, PortfolioEntry[]>): string[] {
  return Object.entries(portfolio).flatMap(([sectionId, entries]) => {
    const keys = portfolioSections.find((s) => s.id === sectionId)?.fields.filter((f) => f.type === 'video').map((f) => f.key) ?? [];
    return entries.flatMap((e) => keys.map((k) => e.values[k] ?? '').filter(Boolean));
  });
}

/** Checks portfolio entries against their section definitions: known section, item limit, required fields, video links. */
export function validatePortfolio(portfolio: Record<string, PortfolioEntry[]>, video: VideoRules = {}): string[] {
  const errors: string[] = [];
  for (const [sectionId, entries] of Object.entries(portfolio)) {
    const def = portfolioSections.find((s) => s.id === sectionId);
    if (!def) {
      errors.push(`Unknown portfolio section: ${sectionId}`);
      continue;
    }
    if (entries.length > def.maxItems) errors.push(t('core:Profile.sectionMax', { section: def.label, max: def.maxItems }));
    entries.forEach((entry, i) => {
      for (const field of def.fields) {
        if (field.required && field.type !== 'media' && !entry.values[field.key]?.trim()) {
          errors.push(t('core:Profile.required', { section: def.label, n: i + 1, field: field.label }));
        }
        if (field.type === 'video' && entry.values[field.key]) {
          const problem = videoValueError(entry.values[field.key]!, video);
          if (problem) errors.push(t('core:Profile.itemProblem', { section: def.label, n: i + 1, problem }));
        }
      }
    });
  }
  return errors;
}


export interface ProfileWrite extends ProfileBasics {
  roles: { roleId: string; rank: 1 | 2 | 3 }[];
  portfolio: Record<string, PortfolioEntry[]>;
  /** Unset leaves the member's links as they are. */
  links?: ProfileLink[];
}

export type WriteResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

/** keepRoleIds: roles the member already holds, which stay valid even if since retired. */
export function validateProfileWrite(input: ProfileWrite, keepRoleIds: readonly string[] = [], video: VideoRules = {}): string[] {
  const parsed = basicsSchema.extend({ roles: roleSelectionSchemaFor(keepRoleIds) }).safeParse(input);
  const errors = parsed.success ? [] : parsed.error.issues.map((i) => i.message);
  return [...new Set([...errors, ...validatePortfolio(input.portfolio, video), ...linkProblems(cleanLinks(input.links))])];
}
