import { t } from '@/core/i18n';
import { editedLevelName, type LevelWordId } from '@/core/membership/levelWords';

const LEVEL_OF: Record<string, LevelWordId> = { emerging: 'storyteller', talent: 'talent', creator: 'filmmaker', talent_creator: 'talent_creator' };
/** A reward path's name: the level's name as the Super Admin words it (MOD-001), else the short built-in one. */
export function pathName(path: string | null | undefined): string {
  const level = path ? LEVEL_OF[path] : undefined;
  return (level && editedLevelName(level)) ?? t(`builder:paths.${path ?? 'none'}`);
}
