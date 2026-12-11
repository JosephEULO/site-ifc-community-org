import { useT } from '@/core/i18n';
import type { FeatureModule } from '@/core/modules/registry';

/**
 * Menu names in the member's language (Languages module). The registry (core/modules/registry.ts) keeps its English
 * labels; screens translate them here by module id, falling back to the registry's own words for a module that has no
 * translation yet. Keys: app:Modules.<id>, app:ModulesShort.<id> (mobile tab bar) and app:NavGroups.<id> (calm menu).
 */
export function useNavLabels() {
  const { t } = useT('app');
  return {
    label: (m: Pick<FeatureModule, 'id' | 'label'>) => t(`Modules.${m.id}`, { defaultValue: m.label }),
    shortLabel: (m: Pick<FeatureModule, 'id' | 'label' | 'shortLabel'>) =>
      m.shortLabel ? t(`ModulesShort.${m.id}`, { defaultValue: m.shortLabel }) : t(`Modules.${m.id}`, { defaultValue: m.label }),
    group: (id: string, fallback: string) => t(`NavGroups.${id}`, { defaultValue: fallback }),
  };
}
