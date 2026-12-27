import { useState } from 'react';
import { View } from 'react-native';
import { usePane } from '@/navigation/pane';
import { useApp } from '@/state/store';
import { Field, IconButton } from './controls';
import { Text } from './Text';
import { READING, useTheme } from './theme';

/** Where a comment or message is typed. The words are kept by `draftKey`, above the layout, until they are sent. */
export function Speak({ draftKey, label, send }: { draftKey: string; label: string; send: (words: string) => Promise<unknown> }) {
  const p = usePane(); const { c } = useTheme();
  const words = useApp((s) => s.drafts[draftKey]) ?? '';
  const setDraft = useApp((s) => s.setDraft);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  const go = async () => {
    if (!words.trim() || busy) return;
    // The box is free for the next words at once. If these don't go, they come back ahead of whatever was typed since.
    setBusy(true); setWrong(''); setDraft(draftKey, '');
    try { await send(words.trim()); } catch (e) {
      const since = useApp.getState().drafts[draftKey] ?? '';
      setDraft(draftKey, since ? `${words.trim()}\n${since}` : words);
      setWrong(e instanceof Error ? e.message : 'That didn’t send. Try again.');
    }
    setBusy(false);
  };
  return (
    <View style={{ borderTopWidth: 1, borderColor: c.line, backgroundColor: c.surface, paddingTop: 8, paddingBottom: p.bottom + 8, paddingLeft: p.margin, paddingRight: p.right + 8 }}>
      {wrong ? <Text look="small" tone="danger" role="alert" style={{ paddingBottom: 6 }}>{wrong}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, width: '100%', maxWidth: READING + 40, alignSelf: 'center' }}>
        <View style={{ flex: 1 }}><Field label={label} placeholder={label} multiline rows={1} value={words} onChangeText={(t) => setDraft(draftKey, t)} style={{ maxHeight: 130 }} /></View>
        <IconButton name="send" label="Send" color={c.gold} disabled={!words.trim() || busy} onPress={() => void go()} />
      </View>
    </View>
  );
}
