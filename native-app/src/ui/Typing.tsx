import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';
/** Lifts the box being typed in above the phone's keyboard. A browser does that by itself. */
export function Typing({ children }: { children: ReactNode }) {
  return <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={{ flex: 1 }}>{children}</KeyboardAvoidingView>;
}
