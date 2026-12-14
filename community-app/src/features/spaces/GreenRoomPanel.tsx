/**
 * On a Green Room's page: the note for members added automatically (whose room it is, and that they can leave any time),
 * and, for the host or a Super Admin, the requests to join waiting for an answer.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { answerGreenRoomRequest, getGreenRoomState } from '@/core/greenRooms';
import { fmtDate, useT } from '@/core/i18n';
import type { Space } from '@/core/types';
import { Button, Card, Icon } from '@/design-system';
import { greenRoomKey } from './GreenRoomJoin';

export function GreenRoomPanel({ space }: { space: Space }) {
  const { viewer } = useViewer();
  const { t } = useT('spaces');
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const { data: state } = useQuery({ queryKey: greenRoomKey(space.id, viewer.member?.id), queryFn: () => getGreenRoomState(viewer, space.id), enabled: Boolean(viewer.member && space.greenRoom) });
  const answer = useMutation({
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) => answerGreenRoomRequest(viewer, id, accept),
    onSuccess: async (r) => {
      if (!r.ok) return setError(r.errors[0] ?? t('common:error'));
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['green-room', space.id] });
      await queryClient.invalidateQueries({ queryKey: ['space-members'] });
    },
  });
  if (!space.greenRoom || !state) return null;
  const host = state.host?.displayName ?? space.greenRoom.hostName;
  return (
    <>
      {state.addedAutomatically && (
        <div role="note" className="flex items-start gap-3 rounded-[var(--radius-card)] border border-tungsten/40 bg-tungsten-soft p-4">
          <Icon name="users" className="mt-0.5 size-5 shrink-0 text-tungsten" />
          <p className="text-sm">{t('GreenRoom.joinNote', { name: host })}</p>
        </div>
      )}
      {state.canManage && (
        <Card className="flex flex-col gap-3 p-4">
          <h2 className="font-display text-xl">{t('GreenRoom.requestsTitle')}</h2>
          {state.requests.length === 0 ? <p className="text-sm text-muted">{t('GreenRoom.noRequests')}</p> : (
            <ul className="flex flex-col gap-3">
              {state.requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 first:border-0 first:pt-0">
                  <div className="min-w-0">
                    <p className="font-semibold">{r.member.displayName}</p>
                    <p className="text-xs text-muted">{t('GreenRoom.askedOn', { date: fmtDate(r.createdAt, { day: 'numeric', month: 'short', year: 'numeric' }) })}</p>
                    {r.message && <p className="mt-1 break-words text-sm">{r.message}</p>}
                  </div>
                  <div className="flex gap-2">
                    <Button type="button" disabled={answer.isPending} onClick={() => answer.mutate({ id: r.id, accept: true })} aria-label={t('GreenRoom.approveLabel', { name: r.member.displayName })}>{t('GreenRoom.approve')}</Button>
                    <Button type="button" variant="secondary" disabled={answer.isPending} onClick={() => answer.mutate({ id: r.id, accept: false })} aria-label={t('GreenRoom.declineLabel', { name: r.member.displayName })}>{t('GreenRoom.decline')}</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {error && <p role="alert" className="text-xs text-danger">{error}</p>}
        </Card>
      )}
    </>
  );
}
