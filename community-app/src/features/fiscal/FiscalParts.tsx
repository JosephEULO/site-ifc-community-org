import { ButtonLink, EmptyState, Icon } from '@/design-system';
import type { FiscalAccess } from '@/core/fiscal';
import { fmtMoney, useT } from '@/core/i18n';

/** Shown while the module is off: members see nothing; the Super Admin sees the pages with this note. */
export function FiscalGate({ access, children }: { access: FiscalAccess | undefined; children: React.ReactNode }) {
  const { t } = useT('fiscal');
  if (!access) return null;
  if (!access.visible) {
    return <EmptyState page title={t('FiscalGate.unavailableTitle')} action={<ButtonLink to="/" variant="secondary">{t('FiscalGate.backHome')}</ButtonLink>}>{t('FiscalGate.unavailableBody')}</EmptyState>;
  }
  return (
    <>
      {!access.on && (
        <div role="note" className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
          <Icon name="lock" className="size-4 text-tungsten" />
          <span className="min-w-0 flex-1 break-words">{t('FiscalGate.offNote')}</span>
          <ButtonLink to="/admin?tab=modules" variant="secondary" className="px-3 py-1.5 text-xs">{t('FiscalGate.adminModules')}</ButtonLink>
        </div>
      )}
      {children}
    </>
  );
}

/** Application statuses; the words are in fiscal.json under Status. */
export type FiscalStatus = 'submitted' | 'approved' | 'declined' | 'withdrawn';

/** Whole US dollars in the language on screen: "$12,000" in English, "12 000 $US" in French. */
export const money = (n: number) => fmtMoney(n, 'USD', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
