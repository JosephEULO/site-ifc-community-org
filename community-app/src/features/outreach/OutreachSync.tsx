import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { pushConfig } from '@/core/outreach';
import { relinkPush, unlinkPushUnless } from '@/core/outreach/oneSignal';

/**
 * Keeps this device linked to the signed-in member for push (OneSignal wants that on every visit), and unlinks it on
 * the next visit after they sign out, their session ends or someone else signs in on it. Loads nothing for visitors or for members who haven't turned push on. Renders nothing.
 */
export function OutreachSync() {
  const { viewer } = useViewer();
  const memberId = viewer.member?.id ?? null;
  const { data } = useQuery({ queryKey: ['push-config', memberId], queryFn: () => pushConfig(viewer), enabled: Boolean(memberId), staleTime: 10 * 60_000 });
  useEffect(() => {
    // Signed out, a different member, or a session that ended elsewhere: unlink a device left linked to someone else.
    void unlinkPushUnless(memberId).then(() => {
      if (memberId && data?.available && data.optIn && data.appId) void relinkPush(data.appId, memberId).catch(() => {});
    });
  }, [memberId, data?.available, data?.optIn, data?.appId]);
  return null;
}
