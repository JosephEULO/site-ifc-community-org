import type { ReactNode } from 'react';
import { SafeAreaView } from 'react-native-screens/experimental';
/** Keeps a page clear of the system's tab bar, wherever the system put it. */
export function TabPage({ children }: { children?: ReactNode }) {
  return <SafeAreaView edges={{ bottom: true, left: true, right: true }} style={{ flex: 1 }}>{children}</SafeAreaView>;
}
