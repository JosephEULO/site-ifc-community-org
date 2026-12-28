/**
 * The join control for a Green Room (switch green_rooms): it uses the "Application only" type, so instead of Join a
 * member asks to join and the host approves by hand. Members can leave any time; the host stays.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { leaveSpace } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { askToJoinGreenRoom, getGreenRoomState, withdrawGreenRoomRequest } from '@/core/greenRooms';
import { useT } from '@/core/i18n';
import type { Space } from '@/core/types';
import { Button, ButtonLink, Icon } from '@/design-system';
import { useRefreshSession } from '@/features/account/SessionSync';
import { useSpaceText } from './greenRoomText';

export const greenRoomKey = (spaceId: string, who: string | undefined) => ['green-room', spaceId, who];

export function GreenRoomJoin({ space, compact = false }: { space: Space; compact?: boolean }) {
  const { viewer } = useViewer();
  const { t } = useT('spaces');
  const text = useSpaceText();
  const queryClient = useQueryClient();
  const refreshSession = useRefreshSession();
  const [error, setError] = useState<string | null>(null);
  const key = greenRoomKey(space.id, viewer.member?.id);
  const { data: state } = useQuery({ queryKey: key, queryFn: () => getGreenRoomState(viewer, space.id), enabled: Boolean(viewer.member) });
  const pad = compact ? 'px-4 py-2.5' : undefined;
  const name = text.title(space);
  const act = useMutation({
    mutationFn: (what: 'ask' | 'withdraw' | 'leave') => (what === 'ask' ? askToJoinGreenRoom(viewer, space.id, '')
      : what === 'withdraw' ? withdrawGreenRoomRequest(viewer, space.id)
      : leaveSpace(viewer, space.id).then((r) => (r.ok ? { ok: true as const, value: null } : r))),
    onSuccess: async (r) => {
      if (!r.ok) return setError(r.errors[0] ?? t('JoinButton.failed'));
      setError(null);
      await refreshSession();
      await queryClient.invalidateQueries({ queryKey: ['green-room', space.id] });
    },
    onError: (e) => setError(e instanceof Error && e.message ? e.message : t('common:error')),
  });

  let control: React.ReactNode = null;
  if (!viewer.member) control = <ButtonLink to="/join" className={pad}>{t('JoinButton.joinCollective')}</ButtonLink>;
  else if (!state) control = null;
  else if (state.isHost) control = <span className="label-caps inline-flex items-center gap-2 text-tungsten"><Icon name="admin" className="size-4" />{t('GreenRoom.youHost')}</span>;
  else if (state.isMember) {
    control = (
      <Button type="button" variant="secondary" className={pad} disabled={act.isPending} onClick={() => act.mutate('leave')} aria-label={t('JoinButton.leaveLabel', { space: name })}>
        {t('JoinButton.joinedLeave')}
      </Button>
    );
  } else if (state.canManage) control = <span className="label-caps inline-flex items-center gap-2 text-tungsten"><Icon name="admin" className="size-4" />{t('JoinButton.roomAdmin')}</span>;
  else if (state.myRequest === 'waiting') {
    control = (
      <span className="inline-flex flex-wrap items-center gap-3">
        <span className="label-caps text-muted">{t('GreenRoom.requested')}</span>
        <Button type="button" variant="secondary" className={pad} disabled={act.isPending} onClick={() => act.mutate('withdraw')}>{t('GreenRoom.withdraw')}</Button>
      </span>
    );
  } else {
    control = (
      <Button type="button" className={pad} disabled={act.isPending} onClick={() => act.mutate('ask')} aria-label={t('GreenRoom.askLabel', { space: name })}>
        {t('GreenRoom.ask')}
      </Button>
    );
  }
  return (
    <div className="flex flex-col items-start gap-1">
      {control}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}
