/**
 * The check-in a signed-out member started from a scanned QR code (Engagement Tracker), kept for 30 minutes so any sign-in
 * (code, Google, Facebook, passkey) brings them back to /check-in/:token. Kept apart from the page so the app shell can load
 * it without the page.
 */
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { isModuleOn, modulesReady } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { checkInPath } from '@/core/engagement';

const PENDING_KEY = 'ifc.pendingCheckIn';
const PENDING_MINUTES = 30;

function storage(): Storage | null { try { return window.localStorage; } catch { return null; } }
export function rememberPendingCheckIn(token: string) { storage()?.setItem(PENDING_KEY, JSON.stringify({ token, at: Date.now() })); }
export function pendingCheckIn(): string | null {
  try {
    const v = JSON.parse(storage()?.getItem(PENDING_KEY) ?? 'null') as { token?: string; at?: number } | null;
    if (!v?.token || !v.at || Date.now() - v.at > PENDING_MINUTES * 60_000) return null;
    return /^[A-Za-z0-9_-]{32}$/.test(v.token) ? v.token : null;
  } catch { return null; }
}
export function clearPendingCheckIn() { storage()?.removeItem(PENDING_KEY); }

/** After signing in (any way: code, Google, Facebook, passkey), back to the check-in they started. Mounted in the app shell. */
export function PendingCheckInRedirect() {
  const { viewer } = useViewer();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    if (!viewer.member || !modulesReady() || !isModuleOn('engagement_tracker') || pathname.startsWith('/check-in/')) return;
    const token = pendingCheckIn();
    if (token) navigate(checkInPath(token), { replace: true });
  }, [viewer.member, pathname, navigate]);
  return null;
}

