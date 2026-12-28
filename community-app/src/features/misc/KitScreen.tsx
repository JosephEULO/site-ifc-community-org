import { lazy, Suspense, useMemo, type ComponentType } from 'react';
import { useLevel } from '@/core/membership/levels';
import { getModuleAccessRule } from '@/core/api';
import { isKitAccessModule } from '@/core/membership/moduleAccess';
import { useSession } from '@/core/auth/session';
import { kitManifest } from '@/core/modules/kit';
import { useViewer } from '@/core/auth/useViewer';
import { ButtonLink, EmptyState, Icon, Skeleton } from '@/design-system';
import { useT } from '@/core/i18n';
import type { LevelRule } from '@/core/modules/kitTypes';

const EVERYONE: LevelRule = { kind: 'min', tier: 'community', below: 'locked' };

/**
 * A kit module's page (KIT-001), mounted by the router behind the module's switch (ModuleGate): this adds its member level.
 * The level is the owner's setting in Admin › Modules, else the module.json one. Below the level a member sees the locked page, or, with "below": "view", the page with a look-only note. The data
 * service checks the level again on every call (requireLevel), so this only chooses what to show.
 */
export function KitScreen({ id, screen }: { id: string; screen: () => Promise<{ default: ComponentType }> }) {
  const { t } = useT('misc');
  const { viewer } = useViewer();
  const manifest = kitManifest(id);
  const label = t(`admin:modules.${id}.label`, { defaultValue: manifest?.label ?? id });
  useSession((st) => st.storeVersion); // re-read after the owner changes the level
  // The owner's level for it (Admin › Modules, module_access) when there is one, else its module.json level.
  const access = useLevel(isKitAccessModule(id) ? getModuleAccessRule(id) : manifest?.rule ?? EVERYONE);
  const Screen = useMemo(() => lazy(screen), [screen]);
  const page = <Suspense fallback={<Skeleton className="h-80" />}><Screen /></Suspense>;
  if (access === 'full') return page;
  const action = viewer.member
    ? <ButtonLink to="/settings#membership" variant="secondary">{t('ModuleGate.upgrade')}</ButtonLink>
    : <ButtonLink to="/join" variant="secondary">{t('ModuleGate.join')}</ButtonLink>;
  const tier = t('ModuleGate.higherTier');
  if (access === 'locked') {
    return <EmptyState page title={t('ModuleGate.partOf', { label, tier })} action={action}>{t('ModuleGate.higherUnlocks')}</EmptyState>;
  }
  return (
    <>
      <div role="note" className="mb-6 flex flex-wrap items-center justify-between gap-3 border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
        <span className="inline-flex min-w-0 items-center gap-2"><Icon name="lock" className="size-4 shrink-0 text-tungsten" /><span className="min-w-0 break-words">{t('ModuleGate.lookNeedsTier', { label, tier })}</span></span>
        {action}
      </div>
      {page}
    </>
  );
}
