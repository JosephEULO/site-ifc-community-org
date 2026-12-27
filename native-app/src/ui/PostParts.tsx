import { Image } from 'expo-image';
import { Pressable, View } from 'react-native';
import { roleLine, timeAgo } from '@/core/format';
import { type Post, REACTIONS, type ReactionKind } from '@/core/types';
import { usePane } from '@/navigation/pane';
import { useMe } from '@/state/session';
import { usePrivatePicture, useReact } from '@/state/data';
import { Press } from './controls';
import { Icon } from './Icon';
import { Photo } from './Photo';
import { Text } from './Text';
import { READING, TOUCH, useTheme } from './theme';

const WORD: Record<ReactionKind, string> = { heart: 'Love', applause: 'Applause', insight: 'Insight' };

export function PostHead({ post }: { post: Post }) {
  const p = usePane(); const me = useMe();
  return (
    <Press aria-label={`${post.author.name}, ${post.author.role}`} onPress={() => p.open(post.author.id === me.id ? { kind: 'me' } : { kind: 'member', id: post.author.id })} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: TOUCH }}>
      <Photo member={post.author} size={46} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'baseline' }}>
          <Text look="strong" numberOfLines={1} style={{ flexShrink: 1 }}>{post.author.name}</Text>
          <Text look="small" tone="muted">{timeAgo(post.createdAt)}</Text>
        </View>
        <Text look="small" tone="muted" numberOfLines={1}>{roleLine(post.author)}</Text>
      </View>
    </Press>
  );
}

export function PostPicture({ post, ratio }: { post: Post; ratio?: number }) {
  const { c } = useTheme();
  const hidden = usePrivatePicture(post.image?.path);
  if (!post.image) return null;
  const picture = post.image.picture ?? hidden.data ?? null;
  return <Image source={picture} accessibilityLabel={post.image.alt} cachePolicy={post.image.path ? 'memory' : 'disk'} contentFit="cover" transition={150} style={{ width: '100%', aspectRatio: ratio ?? post.image.ratio, backgroundColor: c.surface2 }} />;
}

export function PostActions({ post, onComments }: { post: Post; onComments?: () => void }) {
  const { c } = useTheme();
  const react = useReact();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, marginLeft: -10 }}>
      {REACTIONS.map((kind) => {
        const mine = post.mine.includes(kind); const n = post.counts[kind];
        const color = kind === 'heart' ? c.love : mine ? c.gold : c.muted;
        return (
          <Pressable key={kind} role="button" aria-pressed={mine} aria-selected={mine} aria-label={`${WORD[kind]}, ${n}`} onPress={() => react.mutate({ post, kind })} style={({ pressed }) => ({ minWidth: TOUCH, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
            <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: mine ? c.surface2 : 'transparent' }}>
              <Icon name={kind} size={20} color={color} solid={kind === 'heart' || mine} />
              {n ? <Text look={mine ? 'smallStrong' : 'small'} tone={mine ? 'text' : 'muted'}>{String(n)}</Text> : null}
            </View>
          </Pressable>
        );
      })}
      <View style={{ flex: 1 }} />
      {onComments ? (
        <Press aria-label={`Comments, ${post.comments.length}`} onPress={onComments} style={{ minHeight: TOUCH, minWidth: TOUCH, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'flex-end' }}>
          <Icon name="comment" size={20} color={c.muted} />
          {post.comments.length ? <Text look="small" tone="muted">{String(post.comments.length)}</Text> : null}
        </Press>
      ) : null}
    </View>
  );
}

/** A post in a list: enough to decide, one tap to read it whole. Pictures run edge to edge. */
export function PostRow({ post, inRoom = false, marked = false, roomId }: { post: Post; inRoom?: boolean; marked?: boolean; roomId?: string }) {
  const p = usePane(); const { c } = useTheme();
  const open = () => p.open({ kind: 'post', id: post.id, roomId });
  const beside = p.marked !== null; // the open post is right there, so the list keeps to a glance of each
  const pad = { paddingLeft: p.margin, paddingRight: p.margin + p.right };
  return (
    <View style={{ borderBottomWidth: 1, borderColor: c.line, backgroundColor: marked ? c.surface : 'transparent' }}>
      {marked ? <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, backgroundColor: c.gold }} /> : null}
      <View style={{ width: '100%', maxWidth: READING + p.margin * 2 + p.right, alignSelf: 'center', paddingTop: 14, paddingBottom: 4 }}>
        <View style={pad}><PostHead post={post} /></View>
        <Press onPress={open} testID="post-words" accessibilityHint="Opens the whole post" style={{ paddingTop: 10, gap: 12 }}>
          {post.title ? <Text look="heading" style={pad}>{post.title}</Text> : null}
          <Text numberOfLines={beside ? 3 : 6} style={pad}>{post.body}</Text>
          <PostPicture post={post} ratio={beside ? 2.6 : undefined} />
          {post.more ? <Text look="small" tone="muted" style={pad}>{post.more}</Text> : null}
        </Press>
        <View style={pad}>
          {post.room && !inRoom ? <Text look="small" tone="muted" style={{ paddingTop: 10 }}>In <Text look="smallStrong" tone="gold">{post.room.name}</Text></Text> : null}
          <PostActions post={post} onComments={open} />
        </View>
      </View>
    </View>
  );
}
