/**
 * The shared LIVE treatment for avatars (Joey, 2026-11-15: "Global LIVE Avatar System"). Any picture of a member, an
 * event or a Space asks useLiveAvatar() whether that entity is live right now; when it is, the picture gets the red
 * outline, the LIVE badge over its bottom edge, a "live now" note for screen readers, and a click that opens the
 * session instead of the picture's usual link. Whether someone may see a session is decided by the server: only
 * sessions this member may see are ever in the status (src/core/live/status.ts), and the session's page checks again.
 */
import type { MouseEvent } from 'react';
import { useLiveFor, useLiveStatus, type LiveTarget } from '@/core/live/status';
import { useT } from '@/core/i18n';

export type LiveBadgeSize = 'xs' | 'sm' | 'md' | 'lg';
const TEXT: Record<LiveBadgeSize, string> = { xs: '7px', sm: '8px', md: '10px', lg: '12px' };

export function LiveBadge({ size = 'sm' }: { size?: LiveBadgeSize }) {
  const { t } = useT('ui');
  return (
    <span className="live-badge" aria-hidden style={{ fontSize: TEXT[size] }}>
      <span className="live-badge-dot" />{t('LiveBadge.live')}
    </span>
  );
}

export interface LiveAvatarState {
  live: boolean;
  sessionId: string | null;
  title: string | null;
  /** Spread on the picture's outer element: the outline class, and the click that opens the session. */
  frame: { className?: string; 'data-live-size'?: 'lg'; onClickCapture?: (e: MouseEvent) => void; title?: string };
}

export function useLiveAvatar(target: LiveTarget | null | undefined, large = false): LiveAvatarState {
  const session = useLiveFor(target);
  const { t } = useT('ui');
  if (!session) return { live: false, sessionId: null, title: null, frame: {} };
  const onClickCapture = (e: MouseEvent) => {
    const open = useLiveStatus.getState().open;
    if (!open) return;
    e.preventDefault();
    e.stopPropagation();
    open(session.id);
  };
  return {
    live: true,
    sessionId: session.id,
    title: session.title,
    frame: { className: 'live-avatar', ...(large ? { 'data-live-size': 'lg' as const } : {}), onClickCapture, title: t('LiveBadge.liveNowTitle', { title: session.title }) },
  };
}

/** Screen-reader words for a live picture (the picture itself is hidden from them). */
export function LiveNote({ title }: { title: string | null }) {
  const { t } = useT('ui');
  return <span className="sr-only"> ({title ? t('LiveBadge.noteTitle', { title }) : t('LiveBadge.note')})</span>;
}
