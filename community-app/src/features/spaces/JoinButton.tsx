import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { isDefaultSpace, joinSpace, joinState, leaveSpace, spaceTierNeeded } from '@/core/api';
import { tierName } from '@/core/billing';
import { useViewer } from '@/core/auth/useViewer';
import type { Space } from '@/core/types';
import { Button, ButtonLink, Icon } from '@/design-system';
import { useRefreshSession } from '@/features/account/SessionSync';
import { useT } from '@/core/i18n';
import { GreenRoomJoin } from './GreenRoomJoin';

/** Join or leave a Space, or explain why the viewer can't (apply, invite only, sign in). A Green Room asks to join instead. */
export function JoinButton({ space, compact = false }: { space: Space; compact?: boolean }) {
  return space.greenRoom ? <GreenRoomJoin space={space} compact={compact} /> : <RoomJoinButton space={space} compact={compact} />;
}

function RoomJoinButton({ space, compact = false }: { space: Space; compact?: boolean }) {
  const { viewer } = useViewer();
  const { t } = useT('spaces');
  // Reloads who you are too, so the live site's button turns into "Joined" instead of offering Join again.
  const refreshSession = useRefreshSession();
  const [error, setError] = useState<string | null>(null);
  const state = joinState(viewer, space);
  const pad = compact ? 'px-4 py-2.5' : undefined;
  // On Room cards (compact) the buttons say just Join and Joined (Joey, 2026-11-29). Pressing Joined asks once
  // ("Leave?"); a second press leaves. It goes back to Joined after a few seconds or when focus moves away.
  const [confirmLeave, setConfirmLeave] = useState(false);
  useEffect(() => {
    if (!confirmLeave) return;
    const timer = setTimeout(() => setConfirmLeave(false), 4000);
    return () => clearTimeout(timer);
  }, [confirmLeave]);

  const mutation = useMutation({
    mutationFn: () => (state === 'joined' ? leaveSpace(viewer, space.id) : joinSpace(viewer, space.id)),
    onSuccess: async (result) => {
      if (!result.ok) return setError(result.errors[0] ?? t('JoinButton.failed'));
      setError(null);
      await refreshSession();
    },
    onError: (e) => setError(e instanceof Error && e.message ? e.message : t('common:error')),
  });

  let control: React.ReactNode;
  switch (state) {
    case 'joined':
      control = space.visibility === 'application'
        ? <span className="label-caps inline-flex items-center gap-2 text-tungsten"><Icon name="admin" className="size-4" />{t('JoinButton.labMember')}</span>
        : isDefaultSpace(space)
        ? <span className="label-caps inline-flex items-center gap-2 text-tungsten" title={t('JoinButton.loungeTitle')}><Icon name="users" className="size-4" />{t('JoinButton.member')}</span>
        : compact
        ? (
          <Button
            type="button" variant={confirmLeave ? 'danger' : 'secondary'} className={pad} disabled={mutation.isPending}
            onClick={() => { if (confirmLeave) { setConfirmLeave(false); mutation.mutate(); } else setConfirmLeave(true); }}
            onBlur={() => setConfirmLeave(false)}
            aria-label={confirmLeave ? t('JoinButton.confirmLeaveLabel', { space: space.name }) : t('JoinButton.joinedLabel', { space: space.name })}
          >
            {confirmLeave ? t('JoinButton.leaveConfirm') : t('JoinButton.joined')}
          </Button>
        )
        : <Button type="button" variant="secondary" className={pad} disabled={mutation.isPending} onClick={() => mutation.mutate()} aria-label={t('JoinButton.leaveLabel', { space: space.name })}>{t('JoinButton.joinedLeave')}</Button>;
      break;
    case 'staff':
      // The Room's own moderators and Super Admins look after it without a membership row (Joey, Nov 29): no Join or Apply.
      control = <span className="label-caps inline-flex items-center gap-2 text-tungsten"><Icon name="admin" className="size-4" />{space.visibility === 'application' ? t('JoinButton.labAdmin') : t('JoinButton.roomAdmin')}</span>;
      break;
    case 'can-join':
      control = <Button type="button" className={pad} disabled={mutation.isPending} onClick={() => mutation.mutate()} aria-label={t('JoinButton.joinLabel', { space: space.name })}>{mutation.isPending ? t('JoinButton.joining') : compact ? t('JoinButton.joinShort') : t('JoinButton.join')}</Button>;
      break;
    case 'apply':
      control = <ButtonLink to="/lab/apply" className={pad}>{t('JoinButton.apply')}</ButtonLink>;
      break;
    case 'invite-only':
      control = <span className="label-caps inline-flex items-center gap-2 text-muted"><Icon name="lock" className="size-4" />{t('JoinButton.inviteOnly')}</span>;
      break;
    case 'needs-tier': {
      const needed = spaceTierNeeded(space);
      control = <ButtonLink to="/settings#membership" variant="secondary" className={pad} aria-label={needed ? t('JoinButton.tierLabel', { space: space.name, tier: tierName(needed) }) : t('JoinButton.paidLabel', { space: space.name })}>{needed ? t('JoinButton.tierUp', { tier: tierName(needed) }) : t('JoinButton.paid')}</ButtonLink>;
      break;
    }
    case 'sign-in':
      control = <ButtonLink to="/join" className={pad}>{t('JoinButton.joinCollective')}</ButtonLink>;
      break;
  }

  return (
    <div className="flex flex-col items-start gap-1">
      {control}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}
