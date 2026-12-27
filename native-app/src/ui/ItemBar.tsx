import type { ReactNode } from 'react';
import { View } from 'react-native';
import { usePane } from '@/navigation/pane';
import { IconButton } from './controls';
import { Text } from './Text';
import { useTheme } from './theme';

/** The bar over an open item. The way back is there only when there is somewhere to go back to. */
export function ItemBar({ title, children, side }: { title?: string; children?: ReactNode; side?: ReactNode }) {
  const p = usePane(); const { c } = useTheme();
  return (
    <View style={{ paddingTop: p.top, paddingRight: p.right + 8, paddingLeft: p.back ? 4 : p.margin, borderBottomWidth: 1, borderColor: c.line, backgroundColor: c.ink }}>
      <View style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {p.back ? <IconButton name="arrow" turn={180} label="Back" onPress={p.back} /> : null}
        <View style={{ flex: 1, minWidth: 0 }}>{title ? <Text look="strong" role="heading" aria-level={2} numberOfLines={1}>{title}</Text> : children}</View>
        {side}
      </View>
    </View>
  );
}
