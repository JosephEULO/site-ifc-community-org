import { Link } from 'react-router';
import type { ApplicationStatus } from '@/core/types';
import { ButtonLink, Icon, Pill } from '@/design-system';
import { useT } from '@/core/i18n';

/** The new Lab look's main button (Joey's mockup, 2026-11-26): a rounded gold button with an arrow. */
export const cineButton = 'inline-flex items-center justify-center gap-3 rounded-lg bg-projector px-6 py-3.5 font-sans text-base font-semibold text-ink shadow-[0_8px_30px_-12px_color-mix(in_srgb,var(--color-projector)_60%,transparent)] transition hover:brightness-110 motion-reduce:transition-none';

/**
 * Where the visitor stands with their Lab application, under the Lab page's title. "cinematic" is the new look. staff: the
 * Lab's moderators and Super Admins who aren't members are inside it already, so they see who they are, not Apply.
 */
export function StatusPanel({ status, signedIn, staff = false, look = 'classic' }: { status: ApplicationStatus; signedIn: boolean; staff?: boolean; look?: 'classic' | 'cinematic' }) {
  const { t } = useT('lab');
  const cine = look === 'cinematic';
  const applyButton = cine
    ? <Link to="/lab/apply" className={`${cineButton} self-start`}>{t('LabLook.apply')}<Icon name="arrow" className="size-5" /></Link>
    : null;
  if (!signedIn) {
    // The new look shows only the button, as in the mockup; the application page explains the free profile first.
    if (applyButton) return applyButton;
    return (
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        {applyButton ?? <ButtonLink to="/lab/apply" variant="lab">{t('StatusPanel.apply')}</ButtonLink>}
        <p className="text-sm text-text/70">{t('StatusPanel.freeFirst')}</p>
      </div>
    );
  }
  if (staff) return <Pill tone="lab" className="self-start text-sm"><Icon name="admin" className="size-4" />{t('StatusPanel.staff')}</Pill>;
  switch (status) {
    case 'approved':
      return <Pill tone="lab" className="self-start text-sm"><Icon name="admin" className="size-4" />{t('StatusPanel.member')}</Pill>;
    case 'pending':
      return (
        <div className="max-w-xl rounded-[var(--radius-card)] border border-projector/30 bg-projector-soft/70 p-4">
          <p className="font-medium text-projector">{t('StatusPanel.pendingTitle')}</p>
          <p className="mt-1 text-sm text-text/80">{t('StatusPanel.pendingBody')}</p>
          <ButtonLink to="/lab/apply" variant="secondary" className="mt-3 px-4 py-2.5">{t('StatusPanel.view')}</ButtonLink>
        </div>
      );
    case 'more_information_requested':
      return (
        <div className="max-w-xl rounded-[var(--radius-card)] border border-tungsten/40 bg-ink/70 p-4">
          <p className="font-medium text-tungsten">{t('StatusPanel.infoTitle')}</p>
          <p className="mt-1 text-sm text-text/80">{t('StatusPanel.infoBody')}</p>
          <ButtonLink to="/lab/apply" variant="lab" className="mt-3 px-4 py-2.5">{t('StatusPanel.update')}</ButtonLink>
        </div>
      );
    case 'declined':
      return (
        <div className="max-w-xl rounded-[var(--radius-card)] border border-line bg-ink/70 p-4">
          <p className="font-medium">{t('StatusPanel.declinedTitle')}</p>
          <ButtonLink to="/lab/apply" variant="secondary" className="mt-3 px-4 py-2.5">{t('StatusPanel.details')}</ButtonLink>
        </div>
      );
    case 'not_applied':
      return applyButton ?? <ButtonLink to="/lab/apply" variant="lab" className="self-start">{t('StatusPanel.apply')}</ButtonLink>;
  }
}
