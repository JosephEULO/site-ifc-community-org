import { type ComponentRef, useRef } from 'react';
import { ScrollView, View } from 'react-native';
import { plural, roleLine, timeAgo } from '@/core/format';
import { usePane } from '@/navigation/pane';
import { useComment, usePost } from '@/state/data';
import { useMe } from '@/state/session';
import { ItemBar } from '@/ui/ItemBar';
import { Typing } from '@/ui/Typing';
import { Notice, stateOf } from '@/ui/Notice';
import { Photo } from '@/ui/Photo';
import { PostActions, PostHead, PostPicture } from '@/ui/PostParts';
import { Press } from '@/ui/controls';
import { Speak } from '@/ui/Speak';
import { Text } from '@/ui/Text';
import { READING, useTheme } from '@/ui/theme';

export function PostPage({ id, roomId }: { id: string; roomId?: string }) {
  const p = usePane(); const { c } = useTheme(); const me = useMe();
  const q = usePost(id, roomId);
  const comment = useComment(id);
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const post = q.data;
  const pad = { paddingLeft: p.margin, paddingRight: p.margin + p.right };
  if (!post) return <View style={{ flex: 1 }}><ItemBar title="Post" />{stateOf(q) ?? <Notice title="This post is gone" words="It may have been taken down by the person who wrote it." />}</View>;
  return (
    <Typing>
      <ItemBar title={post.room ? post.room.name : 'Everyone'} />
      <ScrollView ref={page} style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 18 }} keyboardShouldPersistTaps="handled">
        <View style={{ width: '100%', maxWidth: READING + p.margin * 2 + p.right, alignSelf: 'center', gap: 14 }}>
          <View style={pad}><PostHead post={post} /></View>
          {post.title ? <Text look="heading" style={pad}>{post.title}</Text> : null}
          <Text selectable style={pad}>{post.body}</Text>
          <PostPicture post={post} />
          {post.more ? <Text look="small" tone="muted" style={pad}>{post.more}</Text> : null}
          <View style={pad}><PostActions post={post} /></View>
          <View style={[pad, { gap: 18, borderTopWidth: 1, borderColor: c.line, paddingTop: 18 }]}>
            <Text look="strong">{post.comments.length ? plural(post.comments.length, 'comment') : 'Be the first to answer'}</Text>
            {post.comments.map((x) => (
              <View key={x.id} style={{ flexDirection: 'row', gap: 12 }}>
                <Press aria-label={x.author.name} onPress={() => p.open(x.author.id === me.id ? { kind: 'me' } : { kind: 'member', id: x.author.id })}><Photo member={x.author} size={40} /></Press>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'baseline' }}><Text look="smallStrong" numberOfLines={1} style={{ flexShrink: 1 }}>{x.author.name}</Text><Text look="small" tone="muted">{timeAgo(x.createdAt)}</Text></View>
                  <Text look="small" tone="muted" numberOfLines={1}>{roleLine(x.author)}</Text>
                  <Text selectable style={{ paddingTop: 4 }}>{x.body}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
      <Speak draftKey={`comment:${id}`} label="Add a comment" send={async (words) => { await comment.mutateAsync(words); setTimeout(() => page.current?.scrollToEnd({ animated: true }), 80); }} />
    </Typing>
  );
}
