import { Link } from 'react-router';
import type { Member } from '@/core/types';
import { Avatar, Card, RoleLine, Still } from '@/design-system';

export function ProfileCard({ member }: { member: Member }) {
  return (
    <Link to={`/members/${member.handle}`} className="group block h-full rounded-[var(--radius-card)]">
      <Card className="h-full overflow-hidden transition duration-300 ease-[var(--ease-cine)] group-hover:-translate-y-0.5 group-hover:border-muted/40">
        <Still still={member.banner} decorative className="h-16" />
        <div className="-mt-8 px-5 pb-5">
          <Avatar member={member} size="lg" className="ring-4 ring-surface" />
          <h2 className="mt-3 font-display text-2xl leading-tight">{member.displayName}</h2>
          <div className="mt-1"><RoleLine roles={member.roles} size="lg" /></div>
          <p className="mt-2 text-xs text-muted">{member.location}</p>
          {member.openToCollaborate && (
            <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-success">
              <span aria-hidden className="size-1.5 rounded-full bg-success" />Open to collaborate
            </p>
          )}
        </div>
      </Card>
    </Link>
  );
}
