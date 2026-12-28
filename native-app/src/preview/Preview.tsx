/** The preview page: the real app inside a pretend window, with buttons to fold, open and turn it. Not part of the app. */
import { type ReactNode, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { PretendWindowProvider } from '@/state/window';
import { type Device, DEVICES, type Posture, windowFor } from './windows';

const INK = '#050506', LINE = '#33333a', GOLD = '#fcc01a', WORDS = '#f2f1ee', MUTED = '#a9a9b0';
const EDGE = 10;

export function Preview({ children }: { children: ReactNode }) {
  const page = useWindowDimensions();
  const [device, setDevice] = useState<Device>('duo');
  const [posture, setPosture] = useState<Posture>('closed');
  const [turned, setTurned] = useState(false);
  const [big, setBig] = useState(false);
  const [bar, setBar] = useState(0);
  const folds = DEVICES.find((d) => d.id === device)!.folds;
  const whole = device === 'screen';
  const room = { width: page.width, height: page.height - bar };
  const w = whole ? { ...room, bend: null } : windowFor(device, folds ? posture : 'closed', turned);
  const scale = whole ? 1 : Math.min(1, (room.width - 16) / (w.width + EDGE * 2), (room.height - 20) / (w.height + EDGE * 2));
  const shell = whole ? 0 : EDGE;
  const open = folds && posture !== 'closed' && !whole;
  return (
    <View style={{ flex: 1, backgroundColor: INK }}>
      <View onLayout={(e) => setBar(e.nativeEvent.layout.height)} style={{ paddingHorizontal: 8, paddingVertical: 8, gap: 6, alignItems: 'center', borderBottomWidth: 1, borderColor: LINE }}>
        <Row label="Phone">{DEVICES.map((d) => <Chip key={d.id} on={d.id === device} label={d.label} onPress={() => setDevice(d.id)} />)}</Row>
        <Row label="How it is held">
          {folds ? (['closed', 'open', 'half'] as const).map((p) => <Chip key={p} on={p === posture} label={{ closed: 'Closed', open: 'Open', half: 'Half folded' }[p]} onPress={() => setPosture(p)} />) : null}
          {whole ? null : <Chip toggle on={turned} label="Turned" onPress={() => setTurned(!turned)} />}
          <Chip toggle on={big} label="Big text" onPress={() => setBig(!big)} />
        </Row>
        <Text style={{ color: MUTED, fontSize: 13, fontFamily: 'Inter_400Regular', textAlign: 'center' }}>Made-up members, running in a browser.</Text>
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: whole ? 'flex-start' : 'center', overflow: 'hidden' }}>
        <View style={{ width: (w.width + shell * 2) * scale, height: (w.height + shell * 2) * scale }}>
          <View testID="phone" style={[{ width: w.width + shell * 2, height: w.height + shell * 2, borderRadius: whole ? 0 : 34, backgroundColor: '#1a1a1e', padding: shell, transformOrigin: 'top left', transform: [{ scale }] } as ViewStyle]}>
            <View testID="window" style={{ width: w.width, height: w.height, overflow: 'hidden', borderRadius: whole ? 0 : 24, backgroundColor: '#0b0b0d' }}>
              <PretendWindowProvider value={{ width: w.width, height: w.height, bend: w.bend, textScale: big ? 1.6 : undefined }}>{children}</PretendWindowProvider>
              {open ? <View pointerEvents="none" style={{ position: 'absolute', backgroundColor: 'rgba(255,255,255,0.05)', ...(turned ? { left: 0, right: 0, top: w.height / 2 - 1, height: 2 } : { top: 0, bottom: 0, left: w.width / 2 - 1, width: 2 }) }} /> : null}
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}
function Row({ label, children }: { label: string; children: ReactNode }) { return <View role="group" aria-label={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, justifyContent: 'center' }}>{children}</View>; }
function Chip({ label, on, onPress, toggle = false }: { label: string; on: boolean; onPress: () => void; toggle?: boolean }) {
  const narrow = useWindowDimensions().width < 480;
  return (
    <Pressable role={toggle ? 'switch' : 'radio'} aria-checked={on} onPress={onPress} style={{ minHeight: 40, paddingHorizontal: narrow ? 8 : 13, borderRadius: 8, justifyContent: 'center', borderWidth: 1, borderColor: on ? GOLD : LINE }}>
      <Text style={{ color: on ? GOLD : toggle ? MUTED : WORDS, fontSize: narrow ? 13 : 14, fontFamily: 'Inter_500Medium' }}>{label}</Text>
    </Pressable>
  );
}
