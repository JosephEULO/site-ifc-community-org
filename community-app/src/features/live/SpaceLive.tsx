import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { liveAccess, spaceSessions } from '@/core/live';
import { isModuleOn } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Button, Card, Avatar, memberHref } from '@/design-system';
import { GoLiveDialog } from './GoLiveDialog';
import { LiveDot, sessionWhen } from './LiveParts';

/** Live in a Space: what's on now, the latest replays, and "Go live" for the people who may. Members only. */
export function SpaceLive({ spaceId, spaceName }: { spaceId: string; spaceName: string }) {
  const { viewer, account } = useViewer();
  const { t } = useT('live');
  const version = useSession((s) => s.storeVersion);
  const [going, setGoing] = useState(false);
  const enabled = Boolean(viewer.member) && isModuleOn('live');
  const { data: access } = useQuery({ queryKey: ['live-access', spaceId, account.id, version], queryFn: () => liveAccess(viewer, spaceId), enabled, placeholderData: keepPreviousData });
  const { data: sessions = [] } = useQuery({ queryKey: ['space-live', spaceId, account.id, version], queryFn: () => spaceSessions(viewer, spaceId), enabled, refetchInterval: 30_000 });
  if (!enabled) return null;
  const live = sessions.filter((s) => s.status === 'live');
  const replays = sessions.filter((s) => s.status === 'ended' && s.replayUrl).slice(0, 3);
  if (!live.length && !replays.length && !access?.goLive) return null;
  return (
    <Card as="section" className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl">{t('SpaceLive.heading')}</h2>
        {access?.goLive && !live.some((s) => s.host?.id === viewer.member?.id) && <Button type="button" variant="secondary" className="px-3 py-2 text-xs" onClick={() => setGoing(true)}>{t('GoLiveDialog.goLive')}</Button>}
      </div>
      {live.length === 0 && replays.length === 0 && <p className="text-sm text-muted">{t('SpaceLive.nobody')}</p>}
      <ul className="flex flex-col gap-2">
        {[...live, ...replays].map((s) => (
          <li key={s.id} className="flex items-center gap-3">
            {s.host && <Avatar member={s.host} size="sm" to={memberHref(s.host)} />}
            <span className="min-w-0 flex-1 text-sm">
              <Link to={`/live/${s.id}`} className="font-medium hover:text-tungsten">{s.title}</Link>
              <span className="block text-xs text-muted">{s.status === 'live' ? <span className="inline-flex items-center gap-1.5"><LiveDot />{sessionWhen(s)}</span> : t('SpaceLive.replay', { when: sessionWhen(s) })}</span>
            </span>
          </li>
        ))}
      </ul>
      {going && <GoLiveDialog spaceId={spaceId} spaceName={spaceName} onClose={() => setGoing(false)} />}
    </Card>
  );
}
