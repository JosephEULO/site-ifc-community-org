import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { liveStatus, onLiveChange } from '@/core/live';
import { useLiveStatus } from '@/core/live/status';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';

/** How often the badges check in with the server even when the realtime feed is quiet (it sweeps stale sessions too). */
export const LIVE_STATUS_REFRESH_MS = 30_000;

/**
 * Keeps the one LIVE status (src/core/live/status.ts) in step with the server: loads it on sign-in, applies each
 * session that starts or ends the moment the realtime feed reports it (an ended session clears its LIVE everywhere at
 * once), and refetches when the feed reconnects, the tab comes back, the network returns, and every half minute.
 */
export function LiveStatusSync() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const navigate = useNavigate();
  const viewerRef = useRef(viewer);
  viewerRef.current = viewer;
  const signedIn = Boolean(viewer.member);

  useEffect(() => {
    useLiveStatus.getState().setOpen((id) => navigate(`/live/${id}`));
    return () => useLiveStatus.getState().setOpen(null);
  }, [navigate]);

  useEffect(() => {
    const store = useLiveStatus.getState();
    if (!signedIn) { store.clear(); return; }
    let alive = true;
    const refresh = () => {
      liveStatus(viewerRef.current).then((list) => { if (alive) useLiveStatus.getState().replace(list); }).catch(() => { /* keep what we have; the next check retries */ });
    };
    refresh();
    const stop = onLiveChange((c) => {
      if (!alive) return;
      if (c.kind === 'ended') useLiveStatus.getState().end(c.id);
      refresh();
    });
    const timer = setInterval(refresh, LIVE_STATUS_REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      useLiveStatus.getState().clear();
      stop();
      clearInterval(timer);
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [account.id, version, signedIn]);

  return null;
}
