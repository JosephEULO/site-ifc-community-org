/**
 * The module catalog (Dec 13, 2026): every community module switch with its English label and description, its group,
 * and its default (on, or off until a Super Admin turns it on: "opt-in"). Built from the app's own definitions
 * (adminStore COMMUNITY_MODULES and MODULES_OFF_BY_DEFAULT, groups MODULE_GROUPS), so there is ONE source.
 *
 * The data service serves it at GET /admin/modules/catalog for the separate Super Admin site. Its copy,
 * cloudflare/data/src/moduleCatalog.js, is generated from this by `pnpm gen:modules`, and catalog.sync.test.ts fails
 * whenever the two differ, so they can't drift.
 */
import { COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '../api/adminStore';
import { GROUP_OF_MODULE, GROUP_SWITCH_IDS, MODULE_GROUPS } from './groups';

export interface CatalogModule {
  id: string;
  label: string;
  description: string;
  /** A MODULE_GROUPS id; 'group_switches' for the switch of a whole group; 'menu' for Grouped menu itself. */
  group: string;
  /** What a missing switch row means. */
  defaultOn: boolean;
  /** Off until a Super Admin turns it on (the opposite of defaultOn, kept for readers). */
  optIn: boolean;
}
export interface ModuleCatalog { groups: { id: string; label: string }[]; modules: CatalogModule[] }

export function buildModuleCatalog(): ModuleCatalog {
  const groupSwitches = new Set<string>(GROUP_SWITCH_IDS);
  const modules = COMMUNITY_MODULES.map((m) => {
    const defaultOn = !MODULES_OFF_BY_DEFAULT.has(m.id);
    const group = GROUP_OF_MODULE.get(m.id) ?? (groupSwitches.has(m.id) ? 'group_switches' : 'menu');
    return { id: m.id, label: m.label, description: m.description, group, defaultOn, optIn: !defaultOn };
  });
  return { groups: MODULE_GROUPS.map((g) => ({ id: g.id, label: g.label })), modules };
}

/** The generated file's text (data service copy). */
export function catalogModuleSource(catalog: ModuleCatalog = buildModuleCatalog()): string {
  return [
    '// GENERATED from community-app/src/core/modules/catalog.ts by `pnpm gen:modules`. Do not edit by hand:',
    '// src/core/modules/catalog.sync.test.ts fails when this file and the app\'s module definitions differ.',
    `export const MODULE_CATALOG = Object.freeze(${JSON.stringify(catalog, null, 2)});`,
    '',
  ].join('\n');
}
