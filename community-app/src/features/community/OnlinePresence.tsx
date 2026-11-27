import { useEffect } from 'react';
import { watchOnline, COMMUNITY_IS_DEMO } from '@/core/community';
import { useOnline, useOnlineDotsOn } from '@/core/community/onlineStore';
import { useViewer } from '@/core/auth/useViewer';
import { settingsFor, settingsKey, useSettingsStore } from '@/core/settings/settingsStore';
import { useT } from '@/core/i18n';

/** Who is online right now (milestone 8). Fed by <OnlinePresence />, read by <OnlineDot /> and the shared Avatar. */
export { useOnline, useOnlineDotsOn };

/** Joins the community's presence while the app is open. Mounted once, in the app shell. */
export function OnlinePresence() {
  const { viewer } = useViewer();
  const me = viewer.member?.id ?? null;
  const showOnline = useSettingsStore((s) => settingsFor(s.byMember, settingsKey(me)).privacy.showOnline);
  const byMember = useSettingsStore((s) => s.byMember);
  useEffect(() => watchOnline(me, showOnline, (ids) => useOnline.getState().set(ids)),
    // In the preview the sample list also follows other demo accounts' switches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [me, showOnline, COMMUNITY_IS_DEMO ? byMember : null]);
  return null;
}

/**
 * A small green dot on someone's picture while they're here. Says "Online" to screen readers. The photo beside it is
 * given onlineDot={false}, so the shared Avatar's own dot (the online_dots switch) never doubles this one.
 */
export function OnlineDot({ memberId, className = '' }: { memberId: string; className?: string }) {
  const { t } = useT('community');
  const online = useOnline((s) => s.ids.has(memberId));
  if (!online) return null;
  return (
    <span className={`absolute bottom-0 end-0 block size-3 rounded-full bg-success ring-2 ring-surface ${className}`}>
      <span className="sr-only">{t('OnlineDot.online')}</span>
    </span>
  );
}
