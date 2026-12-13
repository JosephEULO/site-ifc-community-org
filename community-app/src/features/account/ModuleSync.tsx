import { useEffect } from 'react';
import { BACKEND } from '@/core/api/backend';
import { supabase } from '@/core/api/supabaseClient';
import { loadModuleAccess, loadModuleSwitches } from '@/core/api/cloudflareAdmin';
import { adminStore, COMMUNITY_MODULES, type CommunityModuleId } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';

/**
 * On the live site (Supabase or Cloudflare), the menu follows the database's module switches (what the Super Admin set in Admin, Modules), and
 * on Cloudflare also who can use each module, not
 * what this browser last saw. Read once per sign-in and when the tab comes back. The preview keeps its own switches.
 */
export function ModuleSync() {
  const accountId = useSession((s) => s.accountId);
  useEffect(() => {
    if (BACKEND !== 'supabase' && BACKEND !== 'cloudflare') return;
    let alive = true;
    const load = async () => {
      if (BACKEND === 'cloudflare') {
        // The data service's switches (piece 5) and who can use each module; only modules the app knows come back.
        const [switches, access] = await Promise.all([loadModuleSwitches(), loadModuleAccess()]);
        if (!alive) return;
        if (access) adminStore.replaceModuleAccess(access);
        if (!switches) {
          if (!adminStore.modulesReady()) { adminStore.useLastKnownModules(); useSession.getState().bumpStore(); }
          return;
        }
        adminStore.replaceModules(switches as Partial<Record<CommunityModuleId, boolean>>);
        useSession.getState().bumpStore();
        return;
      }
      const { data, error } = await supabase().from('community_modules').select('id, enabled');
      if (!alive) return;
      if (error || !data) {
        if (!adminStore.modulesReady()) { adminStore.useLastKnownModules(); useSession.getState().bumpStore(); }
        return;
      }
      const known = new Set<string>(COMMUNITY_MODULES.map((m) => m.id));
      const switches = Object.fromEntries((data as { id: string; enabled: boolean }[]).filter((r) => known.has(r.id)).map((r) => [r.id, r.enabled])) as Partial<Record<CommunityModuleId, boolean>>;
      adminStore.replaceModules(switches);
      useSession.getState().bumpStore();
    };
    void load();
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive = false; document.removeEventListener('visibilitychange', onVisible); };
  }, [accountId]);
  return null;
}
