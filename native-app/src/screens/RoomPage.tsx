import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { plural } from '@/core/format';
import { usePane } from '@/navigation/pane';
import { useFeed, useRooms } from '@/state/data';
import { useAppWindow } from '@/state/window';
import { Button, IconButton } from '@/ui/controls';
import { JoinButton } from '@/ui/cards';
import { ItemBar } from '@/ui/ItemBar';
import { Notice, stateOf } from '@/ui/Notice';
import { Photo } from '@/ui/Photo';
import { PlaceList } from '@/ui/PlaceList';
import { PostRow } from '@/ui/PostParts';
import { Shade } from '@/ui/Shade';
import { Text, Title } from '@/ui/Text';
import { ON_PHOTO, useTheme } from '@/ui/theme';
import type { Room } from '@/core/types';

export function RoomPage({ id }: { id: string }) {
  const rooms = useRooms(); const feed = useFeed(id);
  const room = rooms.data?.find((r) => r.id === id);
  if (!room) return <View style={{ flex: 1 }}><ItemBar title="Room" />{stateOf(rooms) ?? <Notice title="This Room isn’t here anymore" />}</View>;
  return (
    <PlaceList refresh={feed.refetch} items={feed.data ?? []} keyOf={(x) => x.id} header={<Banner room={room} />}
      empty={stateOf(feed) ?? <Notice icon="comment" title="Nobody has spoken yet" words="Every Room starts with one person saying what they’re working on." />}
      render={(post) => <PostRow post={post} inRoom roomId={id} />} />
  );
}

function Banner({ room }: { room: Room }) {
  const p = usePane(); const w = useAppWindow(); const { c } = useTheme();
  const pad = { paddingLeft: p.margin, paddingRight: p.margin + p.right };
  return (
    <View style={{ gap: 14, paddingBottom: 18 }}>
      {/* Never more than about a third of the window, so the first post still shows on a closed phone. */}
      <View style={{ minHeight: Math.min(250, w.height * 0.34) + p.top, justifyContent: 'flex-end' }}>
        <Image source={room.cover} contentFit="cover" style={StyleSheet.absoluteFill} accessibilityLabel="" />
        <Shade />
        {p.back ? <View style={{ position: 'absolute', top: p.top + 8, left: 8 }}><IconButton plate name="arrow" turn={180} label="Back" onPress={p.back} /></View> : null}
        <View style={[pad, { paddingTop: p.top + 64, paddingBottom: 12 }]}>
          <Title color={ON_PHOTO.text}>{room.name}</Title>
          <Text look="small" color={ON_PHOTO.muted}>{room.tagline}</Text>
        </View>
      </View>
      <View style={[pad, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
        <View style={{ flexDirection: 'row' }}>{room.faces.map((f, i) => <View key={f.id} style={{ marginLeft: i ? -8 : 0, borderWidth: 2, borderColor: c.ink, borderRadius: 9 }}><Photo member={f} size={32} ring={false} /></View>)}</View>
        <Text look="small" tone="muted" style={{ flex: 1 }}>{plural(room.memberCount, 'member')}</Text>
        <JoinButton room={room} />
      </View>
      {room.description ? <Text style={[pad, { maxWidth: 640 + p.margin * 2 }]}>{room.description}</Text> : null}
      {room.joined ? <View style={[pad, { alignItems: 'flex-start' }]}><Button label="Write in this Room" icon="plus" onPress={() => p.open({ kind: 'compose', roomId: room.id })} /></View> : null}
    </View>
  );
}
