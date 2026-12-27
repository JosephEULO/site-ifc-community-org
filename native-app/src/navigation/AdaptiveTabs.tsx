/**
 * The app's own menu (Android and the web): along the bottom on a narrow window, down the left side on a wide or short one.
 * The same tree in both, only its direction changes, so folding never rebuilds a page.
 */
import { TabList, Tabs, TabSlot, TabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import type { ComponentRef, Ref } from 'react';
import { Pressable, View } from 'react-native';
import { RAIL } from '@/core/layout';
import { TABS, tabsFor } from '@/core/switches';
import { useConversations } from '@/state/data';
import { useSession } from '@/state/session';
import { useAppWindow } from '@/state/window';
import { Icon } from '@/ui/Icon';
import { Text } from '@/ui/Text';
import { useTheme } from '@/ui/theme';

export function AdaptiveTabs() {
  const w = useAppWindow(); const { c } = useTheme(); const { switches } = useSession();
  const side = w.nav === 'side';
  return (
    <Tabs style={{ flex: 1, flexDirection: side ? 'row-reverse' : 'column', backgroundColor: c.ink }}>
      <TabSlot style={{ flex: 1, minWidth: 0, minHeight: 0 }} />
      <TabList style={side
        ? { width: RAIL + w.insets.left, paddingLeft: w.insets.left, paddingTop: w.insets.top + 8, paddingBottom: w.insets.bottom + 8, flexDirection: 'column', justifyContent: 'center', gap: w.layout === 'short' ? 0 : 10, borderRightWidth: 1, borderColor: c.line, backgroundColor: c.surface }
        : { paddingBottom: w.insets.bottom, paddingLeft: w.insets.left + 4, paddingRight: w.insets.right + 4, flexDirection: 'row', justifyContent: 'center', borderTopWidth: 1, borderColor: c.line, backgroundColor: c.surface }}>
        {tabsFor(switches).map((t) => (
          <TabTrigger key={t.id} name={t.id} href={t.href} asChild><TabButton id={t.id} side={side} /></TabTrigger>
        ))}
      </TabList>
    </Tabs>
  );
}

function TabButton({ id, side, isFocused, ref, ...press }: Omit<TabTriggerSlotProps, 'ref'> & { id: string; side: boolean; ref?: Ref<ComponentRef<typeof Pressable>> }) {
  const { c } = useTheme(); const { textScale } = useAppWindow();
  const tab = TABS.find((t) => t.id === id)!;
  const waiting = useConversations().data?.some((x) => x.unread) && id === 'messages';
  const size = 11.5 * Math.min(textScale, 1.2);
  return (
    <Pressable ref={ref} {...press} role="tab" aria-selected={isFocused} aria-label={waiting ? `${tab.label}, new messages` : tab.label} style={({ pressed }) => ({ flex: side ? undefined : 1, maxWidth: side ? undefined : 130, minHeight: 58, alignItems: 'center', justifyContent: 'center', gap: 4, opacity: pressed ? 0.6 : 1 })}>
      <View>
        <Icon name={tab.icon} size={23} color={isFocused ? c.gold : c.muted} />
        {waiting ? <View style={{ position: 'absolute', top: -3, right: -6, width: 9, height: 9, borderRadius: 2, backgroundColor: c.gold }} /> : null}
      </View>
      <Text look="smallStrong" tone={isFocused ? 'gold' : 'muted'} maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ fontSize: size, lineHeight: size * 1.25 }}>{tab.label}</Text>
    </Pressable>
  );
}
