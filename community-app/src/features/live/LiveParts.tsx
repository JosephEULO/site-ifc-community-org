import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useLocation } from 'react-router';
import { liveNow, type LiveSession } from '@/core/live';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Avatar, ButtonLink } from '@/design-system';
import type { Member } from '@/core/types';

/** Sessions live now in Spaces this member can see. Refreshes every half minute. */
export function useLiveNow() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  return useQuery({ queryKey: ['live-now', account.id, version], queryFn: () => liveNow(viewer), enabled: Boolean(viewer.member), refetchInterval: 30_000 }).data ?? [];
}

/** A member's picture with the red ring while they're live (plan 2l, item 11). */
export function LiveAvatar({ member, live, size = 'md', className }: { member: Pick<Member, 'displayName' | 'avatar'>; live: boolean; size?: Parameters<typeof Avatar>[0]['size']; className?: string }) {
  return (
    <span className={clsx('relative inline-flex shrink-0 rounded-full', live && 'ring-2 ring-[#e5484d] ring-offset-2 ring-offset-ink', className)}>
      <Avatar member={member} size={size} />
      {live && <span className="sr-only"> (live now)</span>}
    </span>
  );
}

export function LiveDot({ className }: { className?: string }) {
  return <span aria-hidden className={clsx('inline-block size-2 rounded-full bg-[#e5484d] motion-safe:animate-pulse', className)} />;
}

/** The "Live now" bar above every page while someone is live in a Space this member can see. */
export function LiveNowBar() {
  const sessions = useLiveNow();
  const { pathname } = useLocation();
  const shown = sessions.filter((s) => pathname !== `/live/${s.id}`);
  if (!shown.length) return null;
  const s = shown[0]!;
  return (
    <section aria-label="Live now" className="mb-6 flex flex-wrap items-center gap-3 border border-[#e5484d]/50 bg-[#e5484d]/10 px-4 py-3">
      <span className="label-caps inline-flex items-center gap-2 text-[#ff8a8d]"><LiveDot />Live now</span>
      {s.host && <LiveAvatar member={s.host} live size="sm" />}
      <p className="min-w-0 flex-1 text-sm">
        <span className="font-medium">{s.title}</span>
        <span className="text-muted"> · {s.host?.displayName ?? 'A host'} in {s.space.name}{shown.length > 1 ? ` · and ${shown.length - 1} more` : ''}</span>
      </p>
      <ButtonLink to={`/live/${s.id}`} variant="secondary" className="px-3 py-2 text-xs">Watch<span className="sr-only">: {s.title}</span></ButtonLink>
    </section>
  );
}

export function sessionWhen(s: LiveSession): string {
  const d = new Date(s.status === 'live' ? s.startedAt : s.endedAt ?? s.startedAt);
  const t = d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return s.status === 'live' ? `Live since ${t}` : `Ended ${t}`;
}
