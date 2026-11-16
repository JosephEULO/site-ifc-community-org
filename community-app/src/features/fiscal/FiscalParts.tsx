import { ButtonLink, EmptyState, Icon } from '@/design-system';
import type { FiscalAccess } from '@/core/fiscal';

/** Shown while the module is off: members see nothing; the Super Admin sees the pages with this note. */
export function FiscalGate({ access, children }: { access: FiscalAccess | undefined; children: React.ReactNode }) {
  if (!access) return null;
  if (!access.visible) {
    return <EmptyState page title="This page isn’t available" action={<ButtonLink to="/" variant="secondary">Back to Home</ButtonLink>}>It may have moved, or it isn’t open yet.</EmptyState>;
  }
  return (
    <>
      {!access.on && (
        <div role="note" className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
          <Icon name="lock" className="size-4 text-tungsten" />
          <span className="flex-1">Fiscal Sponsorship is switched off. Only you can see it while you set it up; members see nothing until you switch it on.</span>
          <ButtonLink to="/admin?tab=modules" variant="secondary" className="px-3 py-1.5 text-xs">Admin, Modules</ButtonLink>
        </div>
      )}
      {children}
    </>
  );
}

export const STATUS_LABEL = { submitted: 'Waiting for review', approved: 'Approved', declined: 'Declined', withdrawn: 'Withdrawn' } as const;
