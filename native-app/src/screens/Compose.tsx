import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { usePane } from '@/navigation/pane';
import { usePublish, useRooms } from '@/state/data';
import { useApp } from '@/state/store';
import { Button, Field } from '@/ui/controls';
import { ItemBar } from '@/ui/ItemBar';
import { Text } from '@/ui/Text';
import { Typing } from '@/ui/Typing';
import { READING, TOUCH, useTheme } from '@/ui/theme';

export function Compose({ roomId }: { roomId?: string }) {
  const p = usePane(); const { c } = useTheme();
  const key = roomId ? `post:${roomId}` : 'post';
  const words = useApp((s) => s.drafts[key]) ?? '';
  const { setDraft, show, back } = useApp.getState();
  const rooms = (useRooms().data ?? []).filter((r) => r.joined);
  const [where, setWhere] = useState<string | undefined>(roomId);
  const publish = usePublish();
  const post = () => publish.mutate({ body: words.trim(), roomId: where }, { onSuccess: (made) => { setDraft(key, ''); if (p.tab === 'home') show('home', { kind: 'post', id: made.id }); else back(p.tab); } });
  return (
    <Typing>
      <ItemBar title="New post" side={<Button label="Post" busy={publish.isPending} disabled={!words.trim()} onPress={post} />} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingVertical: 18, paddingLeft: p.margin, paddingRight: p.margin + p.right, paddingBottom: p.bottom + 24 }} keyboardShouldPersistTaps="handled">
        <View style={{ width: '100%', maxWidth: READING, alignSelf: 'center', gap: 18, flex: 1 }}>
          {publish.error ? <Text look="small" tone="danger" role="alert">{publish.error.message}</Text> : null}
          <View style={{ minHeight: 180 }}><Field grow multiline label="Your post" placeholder="What are you making? What are you stuck on?" value={words} onChangeText={(t) => setDraft(key, t)} /></View>
          <View role="radiogroup" aria-label="Who sees it" style={{ gap: 8 }}>
            <Text look="strong">Who sees it</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {[{ id: undefined, name: 'All members' }, ...rooms].map((r) => {
                const on = where === r.id;
                return <Pressable key={r.id ?? 'all'} role="radio" aria-checked={on} onPress={() => setWhere(r.id)} style={{ minHeight: TOUCH, paddingHorizontal: 14, borderRadius: 8, justifyContent: 'center', borderWidth: 1, borderColor: on ? c.gold : c.line, backgroundColor: on ? c.surface2 : 'transparent' }}><Text look="smallStrong" tone={on ? 'gold' : 'muted'}>{r.name}</Text></Pressable>;
              })}
            </View>
          </View>
        </View>
      </ScrollView>
    </Typing>
  );
}
