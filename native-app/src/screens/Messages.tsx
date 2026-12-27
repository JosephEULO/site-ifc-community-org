import { View } from 'react-native';
import { timeAgo } from '@/core/format';
import type { Conversation } from '@/core/types';
import { ListDetail } from '@/navigation/ListDetail';
import { usePane } from '@/navigation/pane';
import { useConversations } from '@/state/data';
import { itemKey, useApp } from '@/state/store';
import { Press } from '@/ui/controls';
import { Notice, stateOf } from '@/ui/Notice';
import { PageTop } from '@/ui/PageTop';
import { Photo } from '@/ui/Photo';
import { PlaceList } from '@/ui/PlaceList';
import { Text } from '@/ui/Text';
import { useTheme } from '@/ui/theme';

export function Messages() {
  const conversations = useConversations();
  const first = conversations.data?.[0];
  return <ListDetail tab="messages" standIn={first ? { kind: 'thread', memberId: first.member.id } : null} list={<ConversationList />} />;
}

function ConversationList() {
  const p = usePane();
  const q = useConversations();
  const unread = q.data?.filter((x) => x.unread).length ?? 0;
  return (
    <PlaceList refresh={q.refetch} items={q.data ?? []} keyOf={(x) => x.id}
      header={<PageTop title="*Messages*" words={unread ? `${unread} waiting for you` : 'You’re all caught up.'} />}
      empty={stateOf(q) ?? <Notice icon="messages" title="No messages yet" words="Open a member’s card and say hello." />}
      render={(x) => <Row x={x} marked={p.marked === itemKey({ kind: 'thread', memberId: x.member.id })} />} />
  );
}

function Row({ x, marked }: { x: Conversation; marked: boolean }) {
  const p = usePane(); const { c } = useTheme();
  const draft = useApp((s) => s.drafts[`thread:${x.member.id}`])?.trim();
  const last = x.lastFromMe ? `You: ${x.lastBody}` : x.lastBody;
  return (
    <Press aria-label={`${x.member.name}${x.unread ? ', new message' : ''}. ${last}. ${timeAgo(x.lastAt)}`} onPress={() => p.open({ kind: 'thread', memberId: x.member.id })} style={{ flexDirection: 'row', gap: 14, alignItems: 'center', minHeight: 80, paddingVertical: 12, paddingLeft: p.margin, paddingRight: p.margin + p.right, borderBottomWidth: 1, borderColor: c.line, backgroundColor: marked ? c.surface : 'transparent' }}>
      {marked ? <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: c.gold }} /> : null}
      <Photo member={x.member} size={52} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'baseline' }}>
          <Text look="strong" numberOfLines={1} style={{ flex: 1 }}>{x.member.name}</Text>
          <Text look="small" tone={x.unread ? 'gold' : 'muted'}>{timeAgo(x.lastAt)}</Text>
        </View>
        <Text look={x.unread ? 'smallStrong' : 'small'} tone={x.unread ? 'text' : 'muted'} numberOfLines={2}>{draft ? <Text look="small" tone="gold">Draft: </Text> : null}{draft || last}</Text>
      </View>
      {x.unread ? <View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: c.gold }} /> : null}
    </Press>
  );
}
