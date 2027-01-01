import { useEffect } from 'react';
import { BACKEND } from '@/core/api/backend';
import { supabase } from '@/core/api/supabaseClient';
import { loadModuleAccess, loadModuleSwitches } from '@/core/api/cloudflareAdmin';
import { loadLevelEdits, loadMyLevels } from '@/core/api/memberLevels';
import { syncStudioPhotos } from '@/core/api/studioPhotos';
import { setMyLevels } from '@/core/membership/memberAccess';
import { useLiveSession } from '@/core/auth/liveSession';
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
        // The site's own photos that the Super Admin replaced; they wait for nothing below, and nothing waits for them.
        void syncStudioPhotos().then((changed) => { if (alive && changed) useSession.getState().bumpStore(); });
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
        // The levels' edited names, lists and prices, only while the Super Admin has the Member levels editor on.
        if (adminStore.isModuleOn('member_levels_editor')) {
          const edits = await loadLevelEdits();
          if (alive && edits) { adminStore.replaceLevelEdits(edits); useSession.getState().bumpStore(); }
        }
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

  // While the editor is on, the page gate goes by the levels the data service says this member holds (memberAccess.ts).
  useSession((s) => s.storeVersion);
  const memberId = useLiveSession((s) => s.viewer.member?.id ?? null);
  const editorOn = BACKEND === 'cloudflare' && adminStore.isModuleOn('member_levels_editor');
  const plusOn = editorOn && adminStore.isModuleOn('collective_plus');
  useEffect(() => {
    if (!editorOn || !memberId) { setMyLevels(null); return; }
    let alive = true;
    void loadMyLevels(plusOn).then((held) => {
      if (!alive || !held) return;
      setMyLevels(memberId, held);
      useSession.getState().bumpStore();
    });
    return () => { alive = false; };
  }, [editorOn, plusOn, memberId]);
  return null;
}
