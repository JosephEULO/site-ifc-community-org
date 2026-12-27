import { Image } from 'expo-image';
import { View } from 'react-native';
import { initials } from '@/core/format';
import type { Member, Picture } from '@/core/types';
import { Text } from './Text';
import { useTheme } from './theme';

/** Rounded squares, never round. The ring is the member's role color, the green dot says they're here now. */
export const cornerFor = (size: number) => Math.round(size * 0.22);
export function Photo({ member, size = 44, ring = true, on }: { member: Pick<Member, 'name' | 'photo'> & Partial<Pick<Member, 'roleColor' | 'online'>>; size?: number; ring?: boolean; on?: string }) {
  const { c } = useTheme();
  const line = ring && member.roleColor ? Math.max(2, Math.round(size / 26)) : 0;
  const dot = Math.max(11, Math.round(size * 0.2));
  return (
    <View style={{ width: size, height: size }}>
      <View style={{ flex: 1, borderRadius: cornerFor(size), borderWidth: line, borderColor: member.roleColor, padding: line ? 2 : 0 }}>
        <Square picture={member.photo} name={member.name} corner={Math.max(2, cornerFor(size) - line - (line ? 2 : 0))} size={size} />
      </View>
      {member.online ? <View role="img" aria-label="Online now" style={{ position: 'absolute', right: -3, bottom: -3, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: c.online, borderWidth: 2, borderColor: on ?? c.ink }} /> : null}
    </View>
  );
}
function Square({ picture, name, corner, size }: { picture: Picture; name: string; corner: number; size: number }) {
  const { c } = useTheme();
  return picture
    ? <Image source={picture} accessibilityLabel={name} contentFit="cover" style={{ flex: 1, borderRadius: corner, backgroundColor: c.surface2 }} />
    : <View style={{ flex: 1, borderRadius: corner, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}><Text look="strong" tone="muted" style={{ fontSize: size * 0.34, lineHeight: size * 0.42 }} allowFontScaling={false}>{initials(name)}</Text></View>;
}
