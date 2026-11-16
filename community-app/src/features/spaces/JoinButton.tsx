import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { isDefaultSpace, joinSpace, joinState, leaveSpace, spaceTierNeeded } from '@/core/api';
import { tierName } from '@/core/billing';
import { useViewer } from '@/core/auth/useViewer';
import type { Space } from '@/core/types';
import { Button, ButtonLink, Icon } from '@/design-system';
import { useRefreshSession } from '@/features/account/SessionSync';

/** Join or leave a Space, or explain why the viewer can't (apply, invite only, sign in). */
export function JoinButton({ space, compact = false }: { space: Space; compact?: boolean }) {
  const { viewer } = useViewer();
  // Reloads who you are too, so the live site's button turns into "Joined" instead of offering Join again.
  const refreshSession = useRefreshSession();
  const [error, setError] = useState<string | null>(null);
  const state = joinState(viewer, space);
  const pad = compact ? 'px-4 py-2.5' : undefined;

  const mutation = useMutation({
    mutationFn: () => (state === 'joined' ? leaveSpace(viewer, space.id) : joinSpace(viewer, space.id)),
    onSuccess: async (result) => {
      if (!result.ok) return setError(result.errors[0] ?? 'Something went wrong.');
      setError(null);
      await refreshSession();
    },
    onError: (e) => setError(e instanceof Error && e.message ? e.message : 'Something went wrong. Try again.'),
  });

  let control: React.ReactNode;
  switch (state) {
    case 'joined':
      control = space.visibility === 'application'
        ? <span className="label-caps inline-flex items-center gap-2 text-tungsten"><Icon name="admin" className="size-4" />Lab member</span>
        : isDefaultSpace(space)
        ? <span className="label-caps inline-flex items-center gap-2 text-tungsten" title="Everyone in the Collective is part of the Lounge."><Icon name="users" className="size-4" />Member</span>
        : <Button type="button" variant="secondary" className={pad} disabled={mutation.isPending} onClick={() => mutation.mutate()} aria-label={`Leave ${space.name}`}>Joined · Leave</Button>;
      break;
    case 'can-join':
      control = <Button type="button" className={pad} disabled={mutation.isPending} onClick={() => mutation.mutate()} aria-label={`Join ${space.name}`}>{mutation.isPending ? 'Joining…' : 'Join Space'}</Button>;
      break;
    case 'apply':
      control = <ButtonLink to="/lab/apply" className={pad}>Apply to join</ButtonLink>;
      break;
    case 'invite-only':
      control = <span className="label-caps inline-flex items-center gap-2 text-muted"><Icon name="lock" className="size-4" />Invite only</span>;
      break;
    case 'needs-tier': {
      const needed = spaceTierNeeded(space);
      control = <ButtonLink to="/settings#membership" variant="secondary" className={pad} aria-label={`${space.name} is for ${needed ? tierName(needed) : 'paid'} members and up: see membership`}>{needed ? `${tierName(needed)} and up` : 'Paid members'} · Upgrade</ButtonLink>;
      break;
    }
    case 'sign-in':
      control = <ButtonLink to="/join" className={pad}>Join the Collective</ButtonLink>;
      break;
  }

  return (
    <div className="flex flex-col items-start gap-1">
      {control}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}
