import Svg, { Path } from 'react-native-svg';
import { ICONS } from '@/generated/community';
export type IconName = keyof typeof ICONS;
/** The website's line icons. `solid` fills the shape (the heart is always solid red). */
export function Icon({ name, size = 22, color, solid = false, turn = 0 }: { name: IconName; size?: number; color: string; solid?: boolean; turn?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={solid ? color : 'none'} stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" style={turn ? { transform: [{ rotate: `${turn}deg` }] } : undefined} aria-hidden>
      <Path d={ICONS[name]} />
    </Svg>
  );
}
