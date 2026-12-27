import { Fragment } from 'react';
import { Text as RNText, type TextProps, type TextStyle } from 'react-native';
import { useAppWindow } from '@/state/window';
import { FONT, useTheme } from './theme';

type Look = 'tiny' | 'body' | 'strong' | 'small' | 'smallStrong' | 'heading';
const LOOKS: Record<Look, { size: number; line: number; font: string }> = {
  tiny: { size: 13, line: 1.4, font: FONT.body },
  body: { size: 16, line: 1.5, font: FONT.body }, strong: { size: 16, line: 1.35, font: FONT.bold }, small: { size: 14, line: 1.4, font: FONT.body },
  smallStrong: { size: 14, line: 1.35, font: FONT.bold }, heading: { size: 19, line: 1.25, font: FONT.bold },
};
export interface Props extends TextProps { look?: Look; tone?: 'text' | 'muted' | 'gold' | 'danger' | 'onGold'; color?: string }

/** All words go through here, so the reader's text size and the colors hold everywhere. No box in the app has a fixed height. */
export function Text({ look = 'body', tone = 'text', color, style, ...rest }: Props) {
  const { c } = useTheme();
  const { textScale } = useAppWindow();
  const l = LOOKS[look];
  const base: TextStyle = { fontFamily: l.font, fontSize: l.size * textScale, lineHeight: Math.round(l.size * l.line * textScale), color: color ?? c[tone] };
  return <RNText {...rest} style={[base, style]} />;
}

/** Page titles, with the website's gold italics: "Tonight in the *collective*". 28 closed, 36 open. */
export function Title({ children, size, color, accent, center }: { children: string; size?: number; color?: string; accent?: string; center?: boolean }) {
  const { c } = useTheme();
  const { layout, textScale } = useAppWindow();
  const s = (size ?? (layout === 'compact' || layout === 'short' ? 30 : 38)) * textScale;
  return (
    <RNText role="heading" aria-level={1} style={{ fontFamily: FONT.display, fontSize: s, lineHeight: Math.round(s * 1.08), color: color ?? c.text, letterSpacing: -0.3, textAlign: center ? 'center' : 'auto' }}>
      {children.split('*').map((part, i) => (i % 2 ? <RNText key={i} style={{ fontFamily: FONT.displayItalic, color: accent ?? c.gold }}>{part}</RNText> : <Fragment key={i}>{part}</Fragment>))}
    </RNText>
  );
}
