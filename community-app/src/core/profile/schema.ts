/**
 * Profile write rules, shared by forms and the mock API (and the Phase 2 server).
 * Role rules come from the taxonomy's roleSelectionSchema, so they are enforced below the UI.
 */
import { z } from 'zod';
import { portfolioSections, roleSelectionSchema } from '../taxonomy';
import type { PortfolioEntry } from '../types';

export const HANDLE_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const basicsSchema = z.object({
  displayName: z.string().trim().min(2, 'Add your name (at least 2 characters).').max(60, 'Keep your name under 60 characters.'),
  handle: z.string().trim().min(3, 'Handles need at least 3 characters.').max(30, 'Keep your handle under 30 characters.')
    .regex(HANDLE_PATTERN, 'Use lowercase letters, numbers and single hyphens.'),
  pronouns: z.string().trim().max(30).optional(),
  location: z.string().trim().min(2, 'Add a city or region.').max(60),
  bio: z.string().trim().max(400, 'Keep your bio under 400 characters.'),
  openToCollaborate: z.boolean(),
});

export type ProfileBasics = z.infer<typeof basicsSchema>;

/** Checks portfolio entries against their section definitions: known section, item limit, required fields. */
export function validatePortfolio(portfolio: Record<string, PortfolioEntry[]>): string[] {
  const errors: string[] = [];
  for (const [sectionId, entries] of Object.entries(portfolio)) {
    const def = portfolioSections.find((s) => s.id === sectionId);
    if (!def) {
      errors.push(`Unknown portfolio section: ${sectionId}`);
      continue;
    }
    if (entries.length > def.maxItems) errors.push(`${def.label} holds at most ${def.maxItems} items.`);
    entries.forEach((entry, i) => {
      for (const field of def.fields) {
        if (field.required && field.type !== 'media' && !entry.values[field.key]?.trim()) {
          errors.push(`${def.label}, item ${i + 1}: ${field.label} is required.`);
        }
      }
    });
  }
  return errors;
}

export const profileWriteSchema = basicsSchema.extend({ roles: roleSelectionSchema });

export interface ProfileWrite extends ProfileBasics {
  roles: { roleId: string; rank: 1 | 2 | 3 }[];
  portfolio: Record<string, PortfolioEntry[]>;
}

export type WriteResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export function validateProfileWrite(input: ProfileWrite): string[] {
  const parsed = profileWriteSchema.safeParse(input);
  const errors = parsed.success ? [] : parsed.error.issues.map((i) => i.message);
  return [...new Set([...errors, ...validatePortfolio(input.portfolio)])];
}
