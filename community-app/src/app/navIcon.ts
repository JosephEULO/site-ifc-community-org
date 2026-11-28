import { isModuleOn } from '@/core/api';
import type { FeatureModule } from '@/core/modules/registry';
import type { Icon } from '@/design-system';
import type { ComponentProps } from 'react';

type IconName = ComponentProps<typeof Icon>['name'];

/** The menu icon for a section: Rooms shows the stage door Joey picked (2026-11-28) while film_icons is on. */
export function navIcon(module: Pick<FeatureModule, 'id' | 'icon'>): IconName {
  return module.id === 'spaces' && isModuleOn('film_icons') ? 'roomsDoor' : module.icon;
}
