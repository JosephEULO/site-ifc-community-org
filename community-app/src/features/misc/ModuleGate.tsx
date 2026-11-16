import { getModuleAccessRule, isModuleOn, moduleAccess, modulesReady } from '@/core/api';
import type { CommunityModuleId } from '@/core/api/adminStore';
import { useViewer } from '@/core/auth/useViewer';
import { isAdminsOnly, isTieredModule, unlockingTier } from '@/core/membership/moduleAccess';
import { canAccessAdmin } from '@/core/permissions';
import { ButtonLink, EmptyState, Icon, Skeleton } from '@/design-system';
import { useT } from '@/core/i18n';

/**
 * Shows a page only while its module is switched on, and only to the tiers allowed to use it.
 * Switching off hides it (nothing is deleted). Below the module's tier, members see a locked page
 * with an upgrade prompt, or, if the super-admin allows it, the page with a "look only" note.
 * The page's name comes from misc:ModuleGate.names.<id> in the member's language; `label` is only a fallback for a
 * module with no name there yet.
 */
export function ModuleGate({ id, label: fallback, children }: { id: CommunityModuleId; label?: string; children: React.ReactNode }) {
  const { t } = useT('misc');
  const label = t(`ModuleGate.names.${id}`, { defaultValue: fallback ?? id });
  const { viewer } = useViewer(); // re-renders when settings change
  const admin = canAccessAdmin(viewer);
  // On the live site, wait for the switches rather than call the page switched off for a moment.
  if (!modulesReady()) return <Skeleton className="h-80" aria-label={t('ModuleGate.loading', { label })} />;
  if (!isModuleOn(id)) {
    return (
      <EmptyState
        page
        title={t('ModuleGate.off', { label })}
        action={admin ? <ButtonLink to="/admin?tab=modules" variant="secondary">{t('ModuleGate.manage')}</ButtonLink> : <ButtonLink to="/" variant="secondary">{t('ModuleGate.backHome')}</ButtonLink>}
      >
        {admin ? t('ModuleGate.offAdmin') : t('ModuleGate.offMember')}
      </EmptyState>
    );
  }
  const access = moduleAccess(viewer, id);
  if (access === 'full' || !isTieredModule(id)) return <>{children}</>;
  const rule = getModuleAccessRule(id);
  // Admins only: no tier unlocks it, so there's nothing to upgrade to.
  if (isAdminsOnly(rule)) {
    if (access === 'locked') return <EmptyState page title={t('ModuleGate.adminsOnly', { label })} action={<ButtonLink to="/" variant="secondary">{t('ModuleGate.backHome')}</ButtonLink>}>{t('ModuleGate.checkBack')}</EmptyState>;
    return (
      <>
        <div role="note" className="mb-6 flex items-center gap-2 border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm"><Icon name="lock" className="size-4 shrink-0 text-tungsten" /><span className="min-w-0 break-words">{t('ModuleGate.lookAdminsOnly', { label })}</span></div>
        {children}
      </>
    );
  }
  const tier = unlockingTier(rule);
  const tierName = tier?.name ?? t('ModuleGate.higherTier');
  const upgrade = viewer.member
    ? <ButtonLink to="/settings#membership" variant="secondary">{t('ModuleGate.upgrade')}</ButtonLink>
    : <ButtonLink to="/join" variant="secondary">{t('ModuleGate.join')}</ButtonLink>;
  if (access === 'locked') {
    return (
      <EmptyState page title={t('ModuleGate.partOf', { label, tier: tierName })} action={upgrade}>
        <span className="inline-flex items-center gap-1.5"><Icon name="lock" className="size-4 shrink-0" />{tier ? t('ModuleGate.unlocks', { tier: tier.name, price: tier.price }) : t('ModuleGate.higherUnlocks')}</span>
      </EmptyState>
    );
  }
  return (
    <>
      <div role="note" className="mb-6 flex flex-wrap items-center justify-between gap-3 border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
        <span className="inline-flex min-w-0 items-center gap-2"><Icon name="lock" className="size-4 shrink-0 text-tungsten" /><span className="min-w-0 break-words">{t('ModuleGate.lookNeedsTier', { label, tier: tierName })}</span></span>
        {upgrade}
      </div>
      {children}
    </>
  );
}
