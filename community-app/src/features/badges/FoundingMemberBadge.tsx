/**
 * The Founding Member badge (switch founding_member_badge; owner, Dec 2026): brand gold (#fcc01a, --color-gold). On a
 * profile it is a filled gold pill reading "Founding Member"; on member cards it is a small gold medal beside the name,
 * where the verified check sits, named "Founding Member" for screen readers and in its tooltip. Nothing shows while the
 * switch is off or for anyone who isn't a Founding Member (showsFoundingBadge).
 */
import clsx from 'clsx';
import { showsFoundingBadge } from '@/core/foundingMember';
import { useT } from '@/core/i18n';
import type { Member } from '@/core/types';

/** A five-point star on a round medal: the badge's mark. */
export function FoundingMedal({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <circle cx="12" cy="12" r="11" fill="#fcc01a" />
      <path d="M12 5.2l2 4.2 4.6.6-3.4 3.2.9 4.6L12 15.6l-4.1 2.2.9-4.6-3.4-3.2 4.6-.6z" fill="#0b0b0d" />
    </svg>
  );
}

export function FoundingMemberBadge({ member, variant = 'pill', className }: { member: Pick<Member, 'foundingMember'>; variant?: 'pill' | 'mark'; className?: string }) {
  const { t } = useT('badges');
  if (!showsFoundingBadge(member)) return null;
  const label = t('founding.label');
  if (variant === 'mark') {
    return (
      <span data-testid="founding-member-badge" className={clsx('inline-flex shrink-0', className)} title={label}>
        <FoundingMedal className="size-4" />
        <span className="sr-only">{label}</span>
      </span>
    );
  }
  return (
    <span data-testid="founding-member-badge" title={t('founding.about')}
      className={clsx('inline-flex items-center gap-1.5 border border-[#fcc01a] bg-[#fcc01a] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#0b0b0d]', className)}>
      <FoundingMedal className="size-3.5" />
      {label}
    </span>
  );
}
