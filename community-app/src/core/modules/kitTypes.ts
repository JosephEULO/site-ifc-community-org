/**
 * Types every kit module's ui/index.ts uses (KIT-001). A module exports `ui`: its pages, each a path under the site and a
 * screen that loads only when the page is opened. The app mounts them (src/app/router.tsx), each behind the module's
 * switch (ModuleGate) and its member level (KitScreen), so a module never has to check either itself.
 */
import type { ComponentType } from 'react';

export interface ModuleRoute {
  /** The page's address, without the leading slash, e.g. 'mentorship' or 'mentorship/:id'. */
  path: string;
  /** The screen, loaded the first time the page opens. */
  screen: () => Promise<{ default: ComponentType }>;
}

export interface ModuleUi {
  routes: readonly ModuleRoute[];
}

/**
 * A member-level rule, as module.json's `level` turns into it (scripts/modules/manifest.mjs ruleOf) and as module_access
 * stores it. Stored level ids: Emerging is `storyteller`, Creator is `filmmaker`.
 */
export type LevelId = 'community' | 'storyteller' | 'talent' | 'filmmaker' | 'studio';
export type LevelRule =
  | { kind: 'min'; tier: LevelId; below: 'locked' | 'view' }
  | { kind: 'pick'; tiers: readonly LevelId[]; below: 'locked' | 'view' };

/** A kit module's switch, as `pnpm gen:modules` writes it from its module.json (manifests.generated.ts). */
export interface KitManifest {
  id: string;
  label: string;
  description: string;
  kind: 'module' | 'feature';
  parent: string | null;
  group: string;
  defaultOn: false;
  rule: LevelRule;
  sample: boolean;
}
