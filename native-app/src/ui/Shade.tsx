import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
/** Darkens the bottom of a picture so words on it can be read. */
export function Shade({ strength = 0.9 }: { strength?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#0b0b0d" stopOpacity={strength * 0.15} /><Stop offset="0.45" stopColor="#0b0b0d" stopOpacity={strength * 0.45} /><Stop offset="1" stopColor="#0b0b0d" stopOpacity={strength} /></LinearGradient></Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
