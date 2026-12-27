/**
 * iPhone and iPad: the system's own tab bar. The system decides where it goes, along the bottom on a closed phone and in the
 * strip at the side of an open Duo, which a hand-drawn bar can't do. NOT YET RUN on a phone or simulator (README, "Not checked").
 */
import { NativeTabs } from 'expo-router/native-tabs';
import { TABS, tabsFor } from '@/core/switches';
import { useSession } from '@/state/session';
import { useConversations } from '@/state/data';
import { useTheme } from '@/ui/theme';

export function AdaptiveTabs() {
  const { c } = useTheme(); const { switches } = useSession();
  const shown = new Set(tabsFor(switches).map((t) => t.id));
  const waiting = useConversations().data?.filter((x) => x.unread).length ?? 0;
  return (
    <NativeTabs tintColor={c.gold} backBehavior="initialRoute">
      {TABS.map((t) => (
        <NativeTabs.Trigger key={t.id} name={t.id === 'home' ? 'index' : t.id} hidden={!shown.has(t.id)} contentStyle={{ backgroundColor: c.ink }}>
          <NativeTabs.Trigger.Icon sf={t.sf} />
          <NativeTabs.Trigger.Label>{t.label}</NativeTabs.Trigger.Label>
          {t.id === 'messages' && waiting ? <NativeTabs.Trigger.Badge>{String(waiting)}</NativeTabs.Trigger.Badge> : null}
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
