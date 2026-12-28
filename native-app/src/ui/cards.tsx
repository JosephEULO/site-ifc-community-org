import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { plural, roleLine } from '@/core/format';
import type { Member, Room } from '@/core/types';
import { usePane } from '@/navigation/pane';
import { useJoin } from '@/state/data';
import { useAppWindow } from '@/state/window';
import { Icon } from './Icon';
import { Photo } from './Photo';
import { Shade } from './Shade';
import { Press } from './controls';
import { Text, Title } from './Text';
import { ON_PHOTO, TOUCH, useTheme } from './theme';

/** Leaving asks once: the first press on Joined turns it into Leave?, as on the website, and it turns back by itself. */
export function JoinButton({ room, onPhoto = false }: { room: Room; onPhoto?: boolean }) {
  const { c } = useTheme();
  const join = useJoin();
  const [sure, setSure] = useState(false);
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 4000); return () => clearTimeout(t); }, [sure]);
  const press = () => { if (room.joined && !sure) return setSure(true); setSure(false); join.mutate({ room, joined: !room.joined }); };
  if (room.isPrivate && !room.joined) return <View style={{ minHeight: TOUCH, justifyContent: 'center' }}><Icon name="lock" size={20} color={onPhoto ? ON_PHOTO.text : c.muted} /></View>;
  const gold = !room.joined;
  if (room.joined && !room.canLeave) return <View style={{ minHeight: TOUCH, justifyContent: 'center' }}><Text look="smallStrong" color={onPhoto ? ON_PHOTO.text : c.muted}>Member</Text></View>;
  return (
    <View style={{ alignItems: 'flex-end' }}>
      {join.error ? <Text look="small" color={onPhoto ? ON_PHOTO.text : c.danger} role="alert" style={{ maxWidth: 170, textAlign: 'right' }}>{join.error.message}</Text> : null}
      <Pressable role="button" aria-label={!room.joined ? `Join ${room.name}` : sure ? `Leave ${room.name}?` : `Joined ${room.name}`} disabled={join.isPending} onPress={press} style={({ pressed }) => ({ minHeight: TOUCH, minWidth: 84, justifyContent: 'center', opacity: pressed || join.isPending ? 0.6 : 1 })}>
        <View style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 6, alignItems: 'center', backgroundColor: gold ? (onPhoto ? ON_PHOTO.gold : c.gold) : onPhoto ? 'rgba(11,11,13,0.55)' : 'transparent', borderWidth: 1, borderColor: gold ? 'transparent' : onPhoto ? 'rgba(247,245,240,0.5)' : c.fieldLine }}>
          <Text look="smallStrong" color={gold ? (onPhoto ? '#0b0b0d' : c.onGold) : onPhoto ? ON_PHOTO.text : c.text}>{!room.joined ? 'Join' : sure ? 'Leave?' : 'Joined'}</Text>
        </View>
      </Pressable>
    </View>
  );
}

/** A Room is its banner. The name and the join button share one line at the bottom. */
export function RoomCard({ room, width, marked = false }: { room: Room; /** Of the card: a narrow one gets a smaller name, so a long word isn't cut in two beside the button. */ width: number; marked?: boolean }) {
  const p = usePane(); const { c } = useTheme(); const { largeText } = useAppWindow();
  return (
    <View style={{ borderRadius: 10, overflow: 'hidden', backgroundColor: c.surface2, minHeight: 124, borderWidth: 2, borderColor: marked ? c.gold : 'transparent' }}>
      <Image source={room.cover} contentFit="cover" style={StyleSheet.absoluteFill} accessibilityLabel="" />
      <Shade />
      <Pressable role="button" aria-label={`Open ${room.name}`} onPress={() => p.open({ kind: 'room', id: room.id })} style={StyleSheet.absoluteFill} />
      <View pointerEvents="box-none" style={{ flex: 1, flexDirection: largeText ? 'column' : 'row', justifyContent: 'flex-end', alignItems: largeText ? 'flex-start' : 'flex-end', gap: largeText ? 0 : 10, padding: 12, paddingBottom: 6 }}>
        <View pointerEvents="none" style={{ flex: largeText ? undefined : 1, minWidth: 0, paddingBottom: largeText ? 2 : 8 }}>
          <Title size={width < 330 && !largeText ? 21 : 25} color={ON_PHOTO.text}>{room.name}</Title>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {room.hasNew ? <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: ON_PHOTO.gold }} /> : null}
            <Text look="small" color={ON_PHOTO.muted} numberOfLines={1}>{plural(room.memberCount, 'member')}{room.hasNew ? ' · new posts' : ''}</Text>
          </View>
        </View>
        <JoinButton room={room} onPhoto />
      </View>
    </View>
  );
}

export function MemberCard({ member, marked = false }: { member: Member; marked?: boolean }) {
  const p = usePane(); const { c } = useTheme(); const lines = useAppWindow().largeText ? 2 : 1;
  return (
    <Press aria-label={`${member.name}, ${roleLine(member, false)}`} onPress={() => p.open({ kind: 'member', id: member.id })} style={{ alignItems: 'center', paddingVertical: 16, paddingHorizontal: 5, borderRadius: 10, borderWidth: 1, borderColor: marked ? c.gold : c.line, backgroundColor: c.surface }}>
      <Photo member={member} size={88} on={c.surface} />
      <Text look="strong" numberOfLines={lines} style={{ marginTop: 12, textAlign: 'center' }}>{member.name}</Text>
      <Text look="tiny" tone="muted" numberOfLines={lines} style={{ textAlign: 'center' }}>{roleLine(member)}</Text>
    </Press>
  );
}
