import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { pushConfig } from '@/core/outreach';
import { relinkPush, unlinkPush } from '@/core/outreach/oneSignal';

/**
 * Keeps this device linked to the signed-in member for push (OneSignal wants that on every visit), and unlinks it when
 * they sign out. Loads nothing for visitors or for members who haven't turned push on. Renders nothing.
 */
export function OutreachSync() {
  const { viewer } = useViewer();
  const memberId = viewer.member?.id ?? null;
  const last = useRef<string | null>(null);
  const { data } = useQuery({ queryKey: ['push-config', memberId], queryFn: () => pushConfig(viewer), enabled: Boolean(memberId), staleTime: 10 * 60_000 });
  useEffect(() => {
    if (last.current && last.current !== memberId) void unlinkPush();
    last.current = memberId;
    if (memberId && data?.available && data.optIn && data.appId) void relinkPush(data.appId, memberId).catch(() => {});
  }, [memberId, data?.available, data?.optIn, data?.appId]);
  return null;
}
