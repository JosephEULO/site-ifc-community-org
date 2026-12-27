import { type ComponentRef, useEffect, useRef } from 'react';
import { ScrollView, View } from 'react-native';
import { firstName, roleLine, timeAgo } from '@/core/format';
import { usePane } from '@/navigation/pane';
import { useConversations, useMarkRead, useMember, useMessages, useSend } from '@/state/data';
import { Press } from '@/ui/controls';
import { ItemBar } from '@/ui/ItemBar';
import { Notice, stateOf } from '@/ui/Notice';
import { Photo } from '@/ui/Photo';
import { Speak } from '@/ui/Speak';
import { Text } from '@/ui/Text';
import { Typing } from '@/ui/Typing';
import { READING, useTheme } from '@/ui/theme';
import { useIsFocused } from 'expo-router';

export function Thread({ memberId }: { memberId: string }) {
  const p = usePane(); const { c, isDark } = useTheme();
  const focused = useIsFocused();
  const conversations = useConversations(true);
  const talk = conversations.data?.find((x) => x.member.id === memberId);
  const member = useMember(memberId).data ?? talk?.member;
  const q = useMessages(talk?.id);
  const send = useSend(memberId);
  const { mutate: markRead } = useMarkRead();
  useEffect(() => { if (focused && p.shown && talk?.unread) markRead(talk.id); }, [focused, p.shown, talk?.id, talk?.unread, markRead]);

  // Opens at the newest message and follows new ones, unless the reader has scrolled up to read older ones.
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const atEnd = useRef(true);
  const toEnd = () => { if (atEnd.current) page.current?.scrollToEnd({ animated: false }); };

  const rows = q.data ?? [];
  return (
    <Typing>
      <ItemBar>
        {member ? (
          <Press aria-label={`${member.name}, see profile`} onPress={() => p.open({ kind: 'member', id: memberId })} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 56 }}>
            <Photo member={member} size={38} />
            <View style={{ flex: 1, minWidth: 0 }}><Text look="strong" numberOfLines={1}>{member.name}</Text><Text look="small" tone="muted" numberOfLines={1}>{roleLine(member)}</Text></View>
          </Press>
        ) : null}
      </ItemBar>
      <ScrollView ref={page} style={{ flex: 1 }} onContentSizeChange={toEnd} onLayout={toEnd} scrollEventThrottle={64} keyboardShouldPersistTaps="handled"
        onScroll={({ nativeEvent: e }) => { atEnd.current = e.contentSize.height - e.layoutMeasurement.height - e.contentOffset.y < 60; }}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', paddingVertical: 18, paddingLeft: p.margin, paddingRight: p.margin + p.right }}>
        <View style={{ width: '100%', maxWidth: READING, alignSelf: 'center', gap: 6 }}>
          {conversations.data ? null : stateOf(conversations)}
          {talk && !q.data ? stateOf(q) : null}
          {!talk && conversations.data ? <Notice icon="messages" title={`Say hello to ${member ? firstName(member.name) : 'them'}`} words="Tell them what caught your eye. That’s usually enough." /> : null}
          {rows.map((m, i) => {
            const last = rows[i + 1]?.fromMe !== m.fromMe;
            return (
              <View key={m.id} style={{ alignItems: m.fromMe ? 'flex-end' : 'flex-start', paddingBottom: last ? 10 : 0 }}>
                <View style={{ maxWidth: '84%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, borderBottomRightRadius: m.fromMe && last ? 3 : 14, borderBottomLeftRadius: !m.fromMe && last ? 3 : 14, backgroundColor: m.fromMe ? (isDark ? '#3a2f10' : '#f3e4ba') : c.surface2 }}>{m.hasPhoto ? <Text look="small" tone="muted">A photo. See it on the website.</Text> : null}{m.body ? <Text selectable>{m.body}</Text> : null}</View>
                {last ? <Text look="small" tone="muted" style={{ paddingTop: 4, paddingHorizontal: 4 }}>{timeAgo(m.createdAt)}</Text> : null}
              </View>
            );
          })}
        </View>
      </ScrollView>
      {talk && !talk.canReply
        ? <Text look="small" tone="muted" style={{ padding: 16, paddingBottom: p.bottom + 16, textAlign: 'center' }}>You can’t reply to this conversation.</Text>
        : <Speak draftKey={`thread:${memberId}`} label={member ? `Write to ${firstName(member.name)}` : 'Write a message'} send={(words) => { atEnd.current = true; return send.mutateAsync(words); }} />}
    </Typing>
  );
}
