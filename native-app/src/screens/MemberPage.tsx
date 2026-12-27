import { ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { firstName, roleLine } from '@/core/format';
import { isOn } from '@/core/switches';
import { usePane } from '@/navigation/pane';
import { useCanMessage, useMember } from '@/state/data';
import { useMe, useSession } from '@/state/session';
import { useApp } from '@/state/store';
import { Button } from '@/ui/controls';
import { Icon } from '@/ui/Icon';
import { ItemBar } from '@/ui/ItemBar';
import { Notice, stateOf } from '@/ui/Notice';
import { Photo } from '@/ui/Photo';
import { Text, Title } from '@/ui/Text';
import { READING, useTheme } from '@/ui/theme';

export function MemberPage({ id }: { id: string }) {
  const p = usePane(); const { c } = useTheme(); const me = useMe(); const { switches } = useSession();
  const router = useRouter();
  const q = useMember(id);
  const m = q.data;
  const mine = id === me.id;
  const can = useCanMessage(id).data;
  const say = () => { useApp.getState().show('messages', { kind: 'thread', memberId: id }); router.navigate('/messages'); };
  return (
    <View style={{ flex: 1 }}>
      <ItemBar title={mine ? 'How members see you' : 'Member'} />
      {!m ? stateOf(q) ?? <Notice title="This member isn’t here" /> : (
        <ScrollView contentContainerStyle={{ paddingVertical: 24, paddingLeft: p.margin, paddingRight: p.margin + p.right, paddingBottom: p.bottom + 32 }}>
          <View style={{ width: '100%', maxWidth: READING, alignSelf: 'center', gap: 22 }}>
            <View style={{ flexDirection: 'row', gap: 18, alignItems: 'center' }}>
              <Photo member={m} size={112} />
              <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                <Title size={32}>{m.name}</Title>
                <Text look="small" tone="muted">{roleLine(m, p.width < 460)}</Text>
                {m.verified ? <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}><Icon name="check" size={16} color={c.gold} /><Text look="small" tone="gold">Verified</Text></View> : null}
              </View>
            </View>
            {mine || !isOn(switches, 'messages') || can === undefined ? null : !can
              ? <Text look="small" tone="muted">{firstName(m.name)} can’t get messages from you yet. Sharing a Room usually opens that.</Text>
              : <View style={{ alignItems: 'flex-start' }}><Button label={`Message ${firstName(m.name)}`} icon="messages" onPress={say} /></View>}
            {m.openToCollaborate ? <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 14, borderRadius: 10, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line }}><Icon name="spark" color={c.gold} /><Text look="smallStrong" style={{ flex: 1 }}>Open to working together</Text></View> : null}
            {m.bio ? <Text selectable>{m.bio}</Text> : null}
            {m.skills.length ? (
              <View style={{ gap: 10 }}>
                <Text look="strong">{mine ? 'What you do' : `What ${firstName(m.name)} does`}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{m.skills.map((s) => <View key={s} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6, backgroundColor: c.surface2 }}><Text look="small">{s}</Text></View>)}</View>
              </View>
            ) : null}
          </View>
        </ScrollView>
      )}
    </View>
  );
}
