import { Image } from 'expo-image';
import { View } from 'react-native';
import { firstName } from '@/core/format';
import { ListDetail } from '@/navigation/ListDetail';
import { usePane } from '@/navigation/pane';
import { useFeed } from '@/state/data';
import { useMe } from '@/state/session';
import { itemKey, useApp } from '@/state/store';
import { Press } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { Notice, stateOf } from '@/ui/Notice';
import { Photo } from '@/ui/Photo';
import { PlaceList } from '@/ui/PlaceList';
import { PostRow } from '@/ui/PostParts';
import { Text, Title } from '@/ui/Text';
import { READING, TOUCH, useTheme } from '@/ui/theme';
import logoLight from '@/assets/brand/ifc-logo-light-plain.webp';
import logoDark from '@/assets/brand/ifc-logo-hero.webp';

const hello = (hour: number) => (hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening');

export function Home() {
  const feed = useFeed();
  const first = feed.data?.[0];
  return <ListDetail tab="home" standIn={first ? { kind: 'post', id: first.id } : feed.isSuccess ? { kind: 'compose' } : null} list={<FeedList />} />;
}

function FeedList() {
  const p = usePane();
  const feed = useFeed();
  return (
    <PlaceList refresh={feed.refetch} items={feed.data ?? []} keyOf={(x) => x.id} header={<Top />} empty={stateOf(feed) ?? <Notice icon="comment" title="It’s quiet in here" words="Say what you’re making. Somebody’s been waiting for a reason to answer." action={{ label: 'Write the first post', onPress: () => p.open({ kind: 'compose' }) }} />}
      render={(post) => <PostRow post={post} marked={p.marked === itemKey({ kind: 'post', id: post.id })} />} />
  );
}

function Top() {
  const p = usePane(); const me = useMe(); const { c, isDark } = useTheme();
  const waiting = useApp((s) => s.drafts['post']);
  return (
    <View style={{ borderBottomWidth: 1, borderColor: c.line }}>
      <View style={{ width: '100%', maxWidth: READING + p.margin * 2 + p.right, alignSelf: 'center', paddingTop: p.top + 12, paddingLeft: p.margin, paddingRight: p.margin + p.right, paddingBottom: 16, gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Image source={isDark ? logoDark : logoLight} accessibilityLabel="indie film collective" contentFit="contain" style={isDark ? { width: 58, height: 60 } : { width: 104, height: 36 }} />
          <View style={{ flex: 1 }}><Title size={p.width < 480 ? 28 : 38}>{`${hello(new Date().getHours())}, *${firstName(me.name)}*`}</Title></View>
        </View>
        <Press aria-label="Write a post" onPress={() => p.open({ kind: 'compose' })} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: TOUCH + 8, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: c.fieldLine, backgroundColor: c.field }}>
          <Photo member={{ ...me, online: false }} size={36} />
          <Text tone="muted" numberOfLines={1} style={{ flex: 1 }}>{waiting?.trim() || 'What are you making?'}</Text>
          <Icon name="plus" color={c.gold} />
        </Press>
      </View>
    </View>
  );
}
