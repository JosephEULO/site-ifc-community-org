import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { lastActive } from '@/core/messenger';
import type { MemberCard } from '@/core/collab';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { useStartCall } from './CallLayer';
import { CallIcon } from './CallIcon';
import { useCallStore } from './callStore';

/** "Active 3h ago" from a real last-active time; null when unknown or hidden. */
export function activeAgo(iso: string | null, now = Date.now()): { key: 'activeNowish' | 'activeMinutes' | 'activeHours' | 'activeDays'; count: number } | null {
  if (!iso) return null;
  const ms = now - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return null;
  const min = Math.floor(ms / 60_000);
  if (min < 1) return { key: 'activeNowish', count: 0 };
  if (min < 60) return { key: 'activeMinutes', count: min };
  const h = Math.floor(min / 60);
  if (h < 24) return { key: 'activeHours', count: h };
  const d = Math.floor(h / 24);
  return d <= 30 ? { key: 'activeDays', count: d } : null;
}

/** The line under the name in a chat head's window: "Active now", or "Active 3h ago" when they show being online. */
export function ChatHeadSubline({ memberId, online, isAi }: { memberId: string; online: boolean; isAi: boolean }) {
  const { t } = useT('support');
  const { viewer } = useViewer();
  const { data } = useQuery({ queryKey: ['messenger-last-active', viewer.member?.id, memberId], queryFn: () => lastActive(viewer, memberId), enabled: !online && !isAi, staleTime: 60_000, refetchInterval: 120_000 });
  if (online) return <span className="block text-[11px] text-muted">{t('Docked.activeNow')}</span>;
  const ago = activeAgo(data ?? null);
  if (!ago) return null;
  return <span className="block text-[11px] text-muted">{ago.key === 'activeNowish' ? t('Docked.activeNow') : t(`Calls.${ago.key}`, { count: ago.count })}</span>;
}

const iconButton = 'grid size-8 shrink-0 place-items-center rounded-md text-tungsten hover:bg-surface-2 disabled:opacity-50';

/** The phone and video buttons in a chat head's window: each rings the other member. */
export function ChatHeadCallButtons({ member, canCall, onNote }: { member: Pick<MemberCard, 'id' | 'displayName' | 'handle' | 'avatar'>; canCall: boolean; onNote: (note: string) => void }) {
  const { t } = useT('support');
  const start = useStartCall();
  const busy = useCallStore((s) => Boolean(s.starting) || Boolean(s.call));
  const [pending, setPending] = useState(false);
  const go = async (kind: 'voice' | 'video') => {
    onNote('');
    setPending(true);
    const error = await start(member, kind);
    setPending(false);
    if (error) onNote(error);
  };
  const off = !canCall || busy || pending;
  return (
    <>
      <button type="button" onClick={() => void go('voice')} disabled={off} aria-label={t('Calls.call', { name: member.displayName })} title={t('Calls.call', { name: member.displayName })} className={iconButton}>
        <CallIcon name="phone" className="size-[18px]" />
      </button>
      <button type="button" onClick={() => void go('video')} disabled={off} aria-label={t('Calls.video', { name: member.displayName })} title={t('Calls.video', { name: member.displayName })} className={iconButton}>
        <CallIcon name="video" className="size-[18px]" />
      </button>
    </>
  );
}
