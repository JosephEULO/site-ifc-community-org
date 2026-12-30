/**
 * The module catalog (Dec 13, 2026): every community module switch with its English label and description, its group,
 * and its default (on, or off until a Super Admin turns it on: "opt-in"). Built from the app's own definitions
 * (adminStore COMMUNITY_MODULES and MODULES_OFF_BY_DEFAULT, groups MODULE_GROUPS), so there is ONE source.
 *
 * The data service serves it at GET /admin/modules/catalog for the separate Super Admin site. Its copy,
 * cloudflare/data/src/moduleCatalog.js, is generated from this by `pnpm gen:modules`, and catalog.sync.test.ts fails
 * whenever the two differ, so they can't drift.
 *
 * Kit modules (community-app/modules/<id>/module.json, KIT-001) are in COMMUNITY_MODULES, HIERARCHY and MODULE_GROUPS by
 * the time this runs (manifests.generated.ts), so they appear here like any other switch.
 */
import { COMMUNITY_MODULES, MODULES_OFF_BY_DEFAULT } from '../api/adminStore';
import { GROUP_OF_MODULE, GROUP_SWITCH_IDS, MODULE_GROUPS } from './groups';
import { CORE_AREAS, HIERARCHY, LEVELS, gateOf, moduleCode, type ModuleLevel } from './hierarchy';
import { KIT_MANIFESTS } from './kit';

/** Test-only sample kit modules: in the app's switches while the tests run, never in the data service's copy. */
const SAMPLE_IDS: ReadonlySet<string> = new Set(KIT_MANIFESTS.filter((m) => m.sample).map((m) => m.id));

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
  /** hierarchy.ts: module, feature, connector, app or lab (core areas are listed separately; they have no switch). */
  level: Exclude<ModuleLevel, 'core'>;
  /** Short display code, e.g. M-ROUGH-CUTS. */
  code: string;
  /** The module or core area a feature (or some connectors and lab entries) belongs to; it matters only while that is on. */
  parent: string | null;
  /** The parent switch whose OFF turns this one off too (enforced in the app and the data service), or null. */
  gate: string | null;
}
export interface CoreArea { id: string; label: string; description: string; level: 'core'; code: string }
export interface ModuleCatalog { levels: readonly ModuleLevel[]; groups: { id: string; label: string }[]; core: CoreArea[]; modules: CatalogModule[] }

export function buildModuleCatalog(): ModuleCatalog {
  const groupSwitches = new Set<string>(GROUP_SWITCH_IDS);
  const modules = COMMUNITY_MODULES.map((m) => {
    const defaultOn = !MODULES_OFF_BY_DEFAULT.has(m.id);
    const group = GROUP_OF_MODULE.get(m.id) ?? (groupSwitches.has(m.id) ? 'group_switches' : 'menu');
    const h = HIERARCHY[m.id];
    return { id: m.id, label: m.label, description: m.description, group, defaultOn, optIn: !defaultOn,
      level: h.level, code: moduleCode(h.level, m.id), parent: h.parent ?? null, gate: gateOf(m.id) };
  });
  const core = CORE_AREAS.map((a) => ({ id: a.id, label: a.label, description: a.description, level: 'core' as const, code: moduleCode('core', a.id) }));
  return { levels: LEVELS, groups: MODULE_GROUPS.map((g) => ({ id: g.id, label: g.label })), core, modules };
}

/** The generated file's text (data service copy). */
export function catalogModuleSource(catalog: ModuleCatalog = buildModuleCatalog()): string {
  const shipped = { ...catalog, modules: catalog.modules.filter((m) => !SAMPLE_IDS.has(m.id)) };
  return [
    '// GENERATED from community-app/src/core/modules/catalog.ts by `pnpm gen:modules`. Do not edit by hand:',
    '// src/core/modules/catalog.sync.test.ts fails when this file and the app\'s module definitions differ.',
    `export const MODULE_CATALOG = Object.freeze(${JSON.stringify(shipped, null, 2)});`,
    '',
  ].join('\n');
}
