/**
 * Admin > Modules, "View by" (Dec 13, 2026): what each view needs beyond the switches themselves.
 *   getModuleChanges   the last community switch changes (audit area 'module'), newest first, for "Recently changed"
 *   getModuleSetup     connectors whose keys or settings aren't saved yet, for "Status" (NEEDS SETUP)
 * The preview answers from its own audit trail; the live site from the data service; Supabase has neither.
 */
import { BACKEND } from './backend';
import { adminStore, COMMUNITY_MODULES } from './adminStore';
import { call } from './cloudflareClient';
import { store } from './store';
import { canAccessAdmin } from '../permissions';
import type { Viewer } from '../types';

export interface ModuleChange { id: string; at: string; module: string; on: boolean; actor: { id: string; name: string | null } | null }

const known = new Set<string>(COMMUNITY_MODULES.map((m) => m.id));
const isStructured = (v: unknown): v is { module: string; on: boolean } =>
  Boolean(v && typeof v === 'object' && typeof (v as { module?: unknown }).module === 'string' && typeof (v as { on?: unknown }).on === 'boolean');

function mockChanges(viewer: Viewer): ModuleChange[] | null {
  if (!canAccessAdmin(viewer)) return null;
  return [...adminStore.audit()].reverse()
    .filter((e) => e.area === 'module' && isStructured(e.after) && known.has((e.after as { module: string }).module))
    .slice(0, 50)
    .map((e) => {
      const a = e.after as { module: string; on: boolean };
      const who = store.byId(e.actorId);
      return { id: e.id, at: e.at, module: a.module, on: a.on, actor: who ? { id: who.id, name: who.displayName } : null };
    });
}

export async function getModuleChanges(viewer: Viewer): Promise<ModuleChange[] | null> {
  if (BACKEND === 'mock') return mockChanges(viewer);
  if (BACKEND !== 'cloudflare') return null;
  const r = await call<ModuleChange[]>('/admin/modules/changes');
  return r.ok && Array.isArray(r.value) ? r.value.map((c) => ({ ...c, id: String(c.id) })) : null;
}

/** Ids of switches that need setup before they can be turned on (empty when the backend can't say). */
export async function getModuleSetup(): Promise<Set<string>> {
  if (BACKEND !== 'cloudflare') return new Set();
  const r = await call<{ modules: { id: string; needsSetup?: boolean }[] }>('/admin/modules/catalog');
  return new Set(r.ok ? r.value.modules.filter((m) => m.needsSetup).map((m) => m.id) : []);
}
