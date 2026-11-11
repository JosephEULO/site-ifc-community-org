import { isModuleOn } from '@/core/api/mockApi';
import type { CommunityModuleId } from '@/core/api/adminStore';
import { useViewer } from '@/core/auth/useViewer';
import { canAccessAdmin } from '@/core/permissions';
import { ButtonLink, EmptyState } from '@/design-system';

/** Shows a page only while its module is switched on. Switching off hides it; nothing is deleted. */
export function ModuleGate({ id, label, children }: { id: CommunityModuleId; label: string; children: React.ReactNode }) {
  const { viewer } = useViewer(); // re-renders when settings change
  if (isModuleOn(id)) return <>{children}</>;
  const admin = canAccessAdmin(viewer);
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
