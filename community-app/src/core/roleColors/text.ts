import { t } from '@/core/i18n';
import type { PatternId, RoleColorGroup } from './types';

/** A group's name: the Super Admin's own, or the translated default. */
export function groupLabel(g: Pick<RoleColorGroup, 'id' | 'label'>): string {
  return g.label?.trim() || t(`networking:groups.${g.id}.label`, { defaultValue: g.id });
}

/** The necklace color's name: the Super Admin's own, or the translated default. */
export function glowLabel(g: Pick<RoleColorGroup, 'id' | 'glow'>): string {
  return g.glow?.trim() || t(`networking:groups.${g.id}.glow`, { defaultValue: '' });
}

export function patternLabel(p: PatternId): string {
  return t(`networking:patterns.${p}`);
}
