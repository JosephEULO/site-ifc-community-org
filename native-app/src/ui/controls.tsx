import { type ReactNode, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, type PressableProps, TextInput, type TextInputProps, View, type ViewStyle } from 'react-native';
import { useAppWindow } from '@/state/window';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { FONT, TOUCH, useTheme } from './theme';

/** Anything pressable that isn't a button shape: a row, a card, a photo. Dims while pressed. */
export function Press({ style, children, ...rest }: Omit<PressableProps, 'style' | 'children'> & { style?: ViewStyle; children: ReactNode }) {
  return <Pressable role="button" {...rest} style={({ pressed }) => [style, pressed ? { opacity: 0.72 } : null]}>{children}</Pressable>;
}

/** A way out to the website. A real link in a browser, so it opens even where a page may not open windows itself. */
export function LinkOut({ url, style, children }: { url: string; style?: ViewStyle; children: ReactNode }) {
  const go = Platform.OS === 'web' ? ({ href: url, hrefAttrs: { target: '_blank', rel: 'noopener' } } as object) : { onPress: () => void Linking.openURL(url) };
  return <Press role="link" {...go} style={style}>{children}</Press>;
}

export function Button({ label, onPress, kind = 'gold', icon, busy = false, disabled = false, wide = false }: { label: string; onPress: () => void; kind?: 'gold' | 'line' | 'quiet'; icon?: IconName; busy?: boolean; disabled?: boolean; wide?: boolean }) {
  const { c } = useTheme();
  const off = disabled || busy;
  const color = kind === 'gold' ? c.onGold : c.text;
  return (
    <Pressable role="button" aria-disabled={off} aria-busy={busy} disabled={off} onPress={onPress} style={({ pressed }) => ({
      minHeight: TOUCH, minWidth: TOUCH, maxWidth: 360, width: wide ? '100%' : undefined, paddingHorizontal: kind === 'quiet' ? 12 : 20, paddingVertical: 10, borderRadius: 6, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
      backgroundColor: kind === 'gold' ? c.gold : 'transparent', borderWidth: kind === 'line' ? 1 : 0, borderColor: c.fieldLine, opacity: off ? 0.5 : pressed ? 0.75 : 1,
    })}>
      {busy ? <ActivityIndicator size="small" color={color} /> : icon ? <Icon name={icon} size={18} color={color} /> : null}
      <Text look="smallStrong" color={color} style={{ textAlign: 'center', flexShrink: 1 }}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ name, label, onPress, turn, color, plate = false, disabled = false }: { name: IconName; label: string; onPress: () => void; turn?: number; color?: string; plate?: boolean; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable role="button" aria-label={label} aria-disabled={disabled} disabled={disabled} onPress={onPress} style={({ pressed }) => ({ width: TOUCH, height: TOUCH, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: plate ? 'rgba(11,11,13,0.62)' : 'transparent', opacity: disabled ? 0.4 : pressed ? 0.6 : 1 })}>
      <Icon name={name} turn={turn} color={color ?? (plate ? '#f7f5f0' : c.text)} />
    </Pressable>
  );
}

/** Two or three choices side by side, one always chosen. */
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const { c } = useTheme();
  return (
    <View role="radiogroup" aria-label={label} style={{ flexDirection: 'row', borderWidth: 1, borderColor: c.line, borderRadius: 8, padding: 3, backgroundColor: c.surface }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} role="radio" aria-checked={on} onPress={() => onChange(o.value)} style={{ flex: 1, minHeight: TOUCH, paddingHorizontal: 8, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.surface2 : 'transparent' }}>
            <Text look="smallStrong" tone={on ? 'gold' : 'muted'} style={{ textAlign: 'center' }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Browsers only: the field's own border shows focus, and a box grows with its words as it does on a phone. */
const onWeb = Platform.OS === 'web' ? ({ outlineStyle: 'none', fieldSizing: 'content' } as object) : null;
export function Field({ label, icon, grow = false, ...rest }: TextInputProps & { label: string; icon?: IconName; grow?: boolean }) {
  const { c } = useTheme();
  const { textScale } = useAppWindow();
  const [here, setHere] = useState(false);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: TOUCH, borderRadius: 8, borderWidth: 1, borderColor: here ? c.gold : c.fieldLine, backgroundColor: c.field, paddingHorizontal: 14, flex: grow ? 1 : undefined }}>
      {icon ? <Icon name={icon} size={18} color={c.muted} /> : null}
      <TextInput aria-label={label} placeholderTextColor={c.muted} selectionColor={c.gold} onFocus={() => setHere(true)} onBlur={() => setHere(false)} {...rest} style={[{ flex: 1, minWidth: 0, fontFamily: FONT.body, fontSize: 16 * textScale, color: c.text, paddingVertical: 11, alignSelf: grow ? 'stretch' : 'center', textAlignVertical: grow ? 'top' : 'center' }, onWeb, rest.style]} />
    </View>
  );
}
