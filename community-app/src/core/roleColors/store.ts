/**
 * Role color settings. In the preview they're kept in this browser (like the other demo Admin settings); on the live
 * site they read the defaults until saving for everyone arrives with the Cloudflare move (Event Networking plan, phase 2).
 */
import { useSyncExternalStore } from 'react';
import { BACKEND } from '../api/backend';
import { adminStore } from '../api/adminStore';
import { useSession } from '../auth/session';
import { DEFAULT_SETTINGS } from './defaults';
import type { RoleColorSettings } from './types';

const KEY = 'ifc-role-colors-v1';
const listeners = new Set<() => void>();

/** Saving for everyone needs the database (phase 2); until then only the preview keeps edits. */
export const ROLE_COLORS_EDITABLE = BACKEND !== 'supabase';

function load(): RoleColorSettings {
  if (!ROLE_COLORS_EDITABLE) return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as RoleColorSettings;
      if (Array.isArray(parsed.groups) && Array.isArray(parsed.rules)) return parsed;
    }
  } catch { /* defaults */ }
  return DEFAULT_SETTINGS;
}

let state = load();

export const roleColorStore = {
  get(): RoleColorSettings {
    return state;
  },
  set(next: RoleColorSettings) {
    if (!ROLE_COLORS_EDITABLE) return;
    state = next;
    try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
    listeners.forEach((l) => l());
  },
  reset() {
    state = DEFAULT_SETTINGS;
    try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
    listeners.forEach((l) => l());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function useRoleColorSettings(): RoleColorSettings {
  return useSyncExternalStore(roleColorStore.subscribe, roleColorStore.get, roleColorStore.get);
}

/** Whether the Role Colors module is on (re-checked whenever an Admin change bumps the session). */
export function useRoleColorsOn(): boolean {
  useSession((s) => s.storeVersion);
  return adminStore.isModuleOn('role_colors');
}
