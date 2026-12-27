import { ActivityIndicator, View } from 'react-native';
import { Button } from './controls';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { useTheme } from './theme';

/** What a page says while it has nothing to show: loading, empty, or couldn't be reached. */
export function Notice({ icon = 'spark', title, words, action }: { icon?: IconName; title: string; words?: string; action?: { label: string; onPress: () => void } }) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: 10, paddingVertical: 40, paddingHorizontal: 24 }}>
      <Icon name={icon} size={26} color={c.gold} />
      <Text look="heading" style={{ textAlign: 'center' }}>{title}</Text>
      {words ? <Text tone="muted" style={{ textAlign: 'center', maxWidth: 360 }}>{words}</Text> : null}
      {action ? <View style={{ marginTop: 8 }}><Button kind="line" {...action} /></View> : null}
    </View>
  );
}
export function Loading() { const { c } = useTheme(); return <View role="status" aria-label="Loading" style={{ padding: 40, alignItems: 'center' }}><ActivityIndicator color={c.gold} /></View>; }
/** One of the three, or null when there is something to show. */
export function stateOf(q: { isPending: boolean; isError: boolean; error: Error | null; refetch: () => unknown }) {
  if (q.isPending) return <Loading />;
  if (q.isError) return <Notice icon="warning" title="Couldn’t load this" words={q.error?.message} action={{ label: 'Try again', onPress: () => void q.refetch() }} />;
  return null;
}
