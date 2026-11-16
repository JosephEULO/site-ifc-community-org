import { getModuleAccessRule, isModuleOn, moduleAccess, modulesReady } from '@/core/api';
import type { CommunityModuleId } from '@/core/api/adminStore';
import { useViewer } from '@/core/auth/useViewer';
import { isAdminsOnly, isTieredModule, unlockingTier } from '@/core/membership/moduleAccess';
import { canAccessAdmin } from '@/core/permissions';
import { ButtonLink, EmptyState, Icon, Skeleton } from '@/design-system';

/**
 * Shows a page only while its module is switched on, and only to the tiers allowed to use it.
 * Switching off hides it (nothing is deleted). Below the module's tier, members see a locked page
 * with an upgrade prompt, or, if the super-admin allows it, the page with a "look only" note.
 */
export function ModuleGate({ id, label, children }: { id: CommunityModuleId; label: string; children: React.ReactNode }) {
  const { viewer } = useViewer(); // re-renders when settings change
  const admin = canAccessAdmin(viewer);
  // On the live site, wait for the switches rather than call the page switched off for a moment.
  if (!modulesReady()) return <Skeleton className="h-80" aria-label={`Loading ${label}`} />;
  if (!isModuleOn(id)) {
    return (
      <EmptyState
        page
        title={`${label} is switched off`}
        action={admin ? <ButtonLink to="/admin?tab=modules" variant="secondary">Manage modules</ButtonLink> : <ButtonLink to="/" variant="secondary">Back to Home</ButtonLink>}
      >
        {admin ? 'You switched this part of the community off. Its content is kept and comes back when you switch it on.' : 'This part of the community is resting for now. Check back soon.'}
      </EmptyState>
    );
  }
  const access = moduleAccess(viewer, id);
  if (access === 'full' || !isTieredModule(id)) return <>{children}</>;
  const rule = getModuleAccessRule(id);
  // Admins only: no tier unlocks it, so there's nothing to upgrade to.
  if (isAdminsOnly(rule)) {
    if (access === 'locked') return <EmptyState page title={`${label} is for admins only right now`} action={<ButtonLink to="/" variant="secondary">Back to Home</ButtonLink>}>Check back soon.</EmptyState>;
    return (
      <>
        <div role="note" className="mb-6 flex items-center gap-2 border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm"><Icon name="lock" className="size-4 text-tungsten" />You can look around. {label} is for admins only right now.</div>
        {children}
      </>
    );
  }
  const tier = unlockingTier(rule);
  const tierName = tier?.name ?? 'a higher tier';
  const upgrade = viewer.member
    ? <ButtonLink to="/settings#membership" variant="secondary">Upgrade</ButtonLink>
    : <ButtonLink to="/join" variant="secondary">Join the Collective</ButtonLink>;
  if (access === 'locked') {
    return (
      <EmptyState page title={`${label} is part of ${tierName}`} action={upgrade}>
        <span className="inline-flex items-center gap-1.5"><Icon name="lock" className="size-4" />{tier ? `${tier.name} (${tier.price}) unlocks it, with everything below it.` : 'A higher tier unlocks it.'}</span>
      </EmptyState>
    );
  }
  return (
    <>
      <div role="note" className="mb-6 flex flex-wrap items-center justify-between gap-3 border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
        <span className="inline-flex items-center gap-2"><Icon name="lock" className="size-4 text-tungsten" />You can look around. Taking part in {label} needs {tierName}.</span>
        {upgrade}
      </div>
      {children}
    </>
  );
}
