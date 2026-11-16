/**
 * A project's kind and the usual production stages, in the language on screen (Languages module). The kind is a fixed
 * choice; the stage is typed by whoever made the project, so only the industry's standard stages are translated and
 * anything else shows as written.
 */
import type { ProjectPreview } from '@/core/types';
import { useT } from '@/core/i18n';

const key = (s: string) => s.replace(/[^A-Za-z0-9]/g, '');

export function useProjectLabels() {
  const { t } = useT('projects');
  return {
    kind: (k: ProjectPreview['kind']) => t(`Kinds.${key(k)}`, { defaultValue: k }),
    stage: (s: string) => (key(s) ? t(`Stages.${key(s).toLowerCase()}`, { defaultValue: s }) : s),
  };
}
