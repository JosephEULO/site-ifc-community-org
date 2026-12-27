/** The website's own colors (community-app/src/styles.css), in light and dark. */
import { useColorScheme } from 'react-native';
import { useApp } from '@/state/store';

const dark = {
  ink: '#0b0b0d', surface: '#121215', surface2: '#1d1d21', line: '#2a2a30', field: '#2e2e35', fieldLine: '#6a6a75', text: '#f2f1ee', muted: '#b0b0b4',
  gold: '#fcc01a', onGold: '#0b0b0d', love: '#ff5e6d', online: '#3ecf6b', danger: '#f08a7e', veil: 'rgba(11,11,13,0.72)',
};
const light: typeof dark = {
  ink: '#f7f5f0', surface: '#ffffff', surface2: '#efebe3', line: '#d9d3c8', field: '#ffffff', fieldLine: '#7a7670', text: '#17161b', muted: '#57555c',
  gold: '#836102', onGold: '#ffffff', love: '#c2263a', online: '#1f9d4a', danger: '#b3261e', veil: 'rgba(11,11,13,0.62)',
};
export type Colors = typeof dark;
/** Words on a photo sit on a dark shade in both looks. */
export const ON_PHOTO = { text: '#f7f5f0', muted: '#d6d4ce', gold: '#fcc01a' };

export function useTheme(): { c: Colors; isDark: boolean } {
  const choice = useApp((s) => s.theme);
  const phone = useColorScheme();
  const isDark = choice === 'system' ? phone !== 'light' : choice === 'dark';
  return { c: isDark ? dark : light, isDark };
}

export const FONT = { body: 'Inter_400Regular', medium: 'Inter_500Medium', bold: 'Inter_600SemiBold', display: 'CormorantGaramond_600SemiBold', displayItalic: 'CormorantGaramond_600SemiBold_Italic' };
/** The smallest thing a finger should have to hit. */
export const TOUCH = 48;
export const READING = 640;
