import { Link } from 'react-router';
import type { Member } from '@/core/types';
import { AiBadge, Avatar, Card, RoleLine, showsAiTag, Still } from '@/design-system';
import { OnlineDot } from '../community/OnlinePresence';
import { useT } from '@/core/i18n';

/** Directory card. The name link covers the whole card; role links sit above it and stay clickable. */
export function ProfileCard({ member, spaceSlug }: { member: Member; spaceSlug?: string }) {
  const { t } = useT('profiles');
  return (
    <Card className="group relative h-full overflow-hidden transition duration-300 ease-[var(--ease-cine)] focus-within:border-tungsten/60 hover:-translate-y-0.5 hover:border-muted/40">
      <Still still={member.banner} decorative className="h-16" />
      <div className="-mt-8 px-5 pb-5">
        {/* Avatar centred on the card (Joey, 2026-11-14). */}
        <div className="flex justify-center"><span className="relative inline-block"><Avatar member={member} size="lg" className="ring-4 ring-surface" onlineDot={false} /><OnlineDot memberId={member.id} /></span></div>
        <h2 className="mt-3 font-display text-2xl leading-tight">
          <Link to={`/members/${member.handle}`} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">{member.displayName}</Link>
          {showsAiTag(member) && <AiBadge />}
        </h2>
        <RoleLine roles={member.roles} size="md" spaceSlug={spaceSlug} className="relative z-10 mt-1 w-fit max-w-full" />
        {member.location && <p className="mt-2 text-xs text-muted">{member.location}</p>}
        {member.openToCollaborate && (
          <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-success">
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-success" />{t('openToCollaborate')}
          </p>
        )}
      </div>
    </Card>
  );
}
