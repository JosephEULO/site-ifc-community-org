import { useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { roleLine } from '@/core/format';
import { ListDetail } from '@/navigation/ListDetail';
import { usePane } from '@/navigation/pane';
import { useMe, useSession } from '@/state/session';
import { type ThemeChoice, useApp } from '@/state/store';
import { Button, Choice, Press } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { PageTop } from '@/ui/PageTop';
import { Photo } from '@/ui/Photo';
import { Text } from '@/ui/Text';
import { TOUCH, useTheme } from '@/ui/theme';

export const WEBSITE = 'https://community.theindiefilmcollective.org';
export function You() { return <ListDetail tab="you" standIn={{ kind: 'me' }} list={<Settings />} />; }

function Settings() {
  const p = usePane(); const { c } = useTheme(); const me = useMe();
  const { signOut, api } = useSession();
  const theme = useApp((s) => s.theme); const setTheme = useApp((s) => s.setTheme);
  const [leaving, setLeaving] = useState(false);
  return (
    <ScrollView contentInsetAdjustmentBehavior="never" contentContainerStyle={{ paddingBottom: p.bottom + 32 }}>
      <PageTop title="*You*" />
      <View style={{ paddingLeft: p.margin, paddingRight: p.margin + p.right, gap: 28, width: '100%', maxWidth: 640 }}>
        <Press aria-label="See your profile" onPress={() => p.open({ kind: 'me' })} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 10, borderWidth: 1, borderColor: c.line, backgroundColor: c.surface }}>
          <Photo member={{ ...me, online: true }} size={64} on={c.surface} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text look="heading" numberOfLines={1}>{me.name}</Text>
            <Text look="small" tone="muted" numberOfLines={1}>{roleLine(me)}</Text>
            <Text look="smallStrong" tone="gold">See your profile</Text>
          </View>
          <Icon name="chevron" turn={-90} color={c.muted} />
        </Press>
        <View style={{ gap: 10 }}>
          <Text look="strong">Light or dark</Text>
          <Choice<ThemeChoice> label="Light or dark" value={theme} onChange={setTheme} options={[{ value: 'system', label: 'Like my phone' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
        </View>
        <View style={{ gap: 4 }}>
          <Text look="strong">On the website</Text>
          <Text look="small" tone="muted">Events, films, casting calls and your full settings live there for now.</Text>
          <Press role="link" onPress={() => void Linking.openURL(WEBSITE)} style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="globe" size={20} color={c.gold} /><Text look="smallStrong" tone="gold">Open the community website</Text>
          </Press>
        </View>
        <View style={{ gap: 10, alignItems: 'flex-start' }}>
          <Button kind="line" label="Sign out" busy={leaving} onPress={() => { setLeaving(true); void signOut(); }} />
          {api.kind === 'sample' ? <Text look="small" tone="muted">This copy shows made-up members. Nothing you do here is saved or sent.</Text> : null}
        </View>
      </View>
    </ScrollView>
  );
}
