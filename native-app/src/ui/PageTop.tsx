import type { ReactNode } from 'react';
import { View } from 'react-native';
import { usePane } from '@/navigation/pane';
import { Text, Title } from './Text';

/** The top of a list page: its name, one line about it, and what you can do. Scrolls away with the list. */
export function PageTop({ title, words, side, children }: { title: string; words?: string; side?: ReactNode; children?: ReactNode }) {
  const p = usePane();
  return (
    <View style={{ paddingTop: p.top + 14, paddingLeft: p.margin, paddingRight: p.margin + p.right, paddingBottom: 14, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Title>{title}</Title>
          {words ? <Text look="small" tone="muted">{words}</Text> : null}
        </View>
        {side}
      </View>
      {children}
    </View>
  );
}
