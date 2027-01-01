import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { liveAccess, spaceSessions } from '@/core/live';
import { isModuleOn } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { Button, Card, memberHref, UploadedPicture } from '@/design-system';
import type { LiveSession } from '@/core/live';
import { GoLiveDialog } from './GoLiveDialog';
import { LiveDot, sessionWhen } from './LiveParts';

/**
 * Live in a Space: what's on now, the latest replays, and "Go live" for the people who may. Members only. The sessions
 * are cards in one row (Joey, Nov 16: "cards that line up horizontally"), live ones first: on phones the row scrolls
 * sideways, and on wider screens the cards share the row evenly and it scrolls only when more than fit.
 */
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
      {live.length + replays.length > 0 && (
        <ul aria-label={t('SpaceLive.listLabel', { space: spaceName })} className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2 pt-1 sm:grid sm:auto-cols-[minmax(10.5rem,1fr)] sm:grid-flow-col">
          {[...live, ...replays].map((s) => <SessionCard key={s.id} session={s} />)}
        </ul>
      )}
      {going && <GoLiveDialog spaceId={spaceId} spaceName={spaceName} onClose={() => setGoing(false)} />}
    </Card>
  );
}

/**
 * One session as a card: the host's photo on top with a red LIVE badge while it's live, or a Replay tag once it has
 * ended (a replay never shows LIVE, even while its host is live somewhere else), then the title and when.
 */
function SessionCard({ session: s }: { session: LiveSession }) {
  const isLive = s.status === 'live';
  const host = s.host;
  const { t } = useT('live');
  const initials = (host?.displayName ?? s.title).split(' ').map((p) => p[0]).slice(0, 2).join('');
  return (
    <li className={`relative flex w-56 shrink-0 snap-start flex-col overflow-hidden sm:w-auto rounded-xl border bg-surface-2 transition hover:border-tungsten/60 ${isLive ? 'border-[var(--live-red)] ring-1 ring-[var(--live-red)]' : 'border-line'}`}>
      <div className="relative aspect-video overflow-hidden" style={host ? { background: `linear-gradient(140deg, ${host.avatar.from}, ${host.avatar.to})` } : undefined}>
        <span aria-hidden className="absolute inset-0 grid place-items-center font-display text-3xl font-semibold text-white drop-shadow">{initials}</span>
        {host?.avatar.src && <UploadedPicture still={host.avatar} />}
        <span className="absolute start-2 top-2">
          {isLive
            ? <span aria-hidden className="live-badge" style={{ position: 'static', transform: 'none', fontSize: '12px' }}><span className="live-badge-dot" />{t('ui:LiveBadge.live')}</span>
            : <span className="rounded-md bg-ink/80 px-2 py-0.5 text-xs font-semibold text-text">{t('SpaceLive.replayTag')}</span>}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <Link to={`/live/${s.id}`} className="line-clamp-2 text-sm font-medium leading-snug after:absolute after:inset-0 hover:text-tungsten as-written">{s.title}</Link>
        <span className="text-xs text-muted">{isLive ? <span className="inline-flex items-center gap-1.5"><LiveDot />{sessionWhen(s)}</span> : sessionWhen(s)}</span>
        {/* The host's name opens their profile (Joey: member photos and names lead to the profile), above the card's stream link. */}
        {host && (memberHref(host)
          ? <Link to={memberHref(host)!} className="relative z-[1] self-start break-words text-xs text-muted hover:text-tungsten hover:underline">{host.displayName}</Link>
          : <span className="break-words text-xs text-muted">{host.displayName}</span>)}
      </div>
    </li>
  );
}
