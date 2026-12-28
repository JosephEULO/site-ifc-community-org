import { CormorantGaramond_600SemiBold } from '@expo-google-fonts/cormorant-garamond/600SemiBold';
import { CormorantGaramond_600SemiBold_Italic } from '@expo-google-fonts/cormorant-garamond/600SemiBold_Italic';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { type ComponentType, Fragment, type ReactNode, useEffect } from 'react';
import { View } from 'react-native';
import { appOpenFor } from '@/core/switches';
import { AdaptiveTabs } from '@/navigation/AdaptiveTabs';
import { NotOpen } from '@/screens/NotOpen';
import { SignIn } from '@/screens/SignIn';
import { SessionProvider, useSession } from '@/state/session';
import { AppWindowProvider, useAppWindow } from '@/state/window';
import { Notice } from '@/ui/Notice';
import { useTheme } from '@/ui/theme';

void SplashScreen.preventAutoHideAsync();
const queries = new QueryClient({ defaultOptions: { queries: { staleTime: 30e3, retry: 1 } } });
/** Only the preview build has the frame with the phone buttons; it isn't in the app itself. */
const Frame: ComponentType<{ children: ReactNode }> = process.env.EXPO_PUBLIC_PREVIEW === '1' ? (require('@/preview/Preview') as typeof import('@/preview/Preview')).Preview : Fragment;

export default function RootLayout() {
  const [ready, failed] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, CormorantGaramond_600SemiBold, CormorantGaramond_600SemiBold_Italic });
  if (!ready && !failed) return null; // the splash picture is still up
  return (
    <QueryClientProvider client={queries}>
      <Frame><AppWindowProvider><SessionProvider><Gate /></SessionProvider></AppWindowProvider></Frame>
    </QueryClientProvider>
  );
}

function Gate() {
  const { c, isDark } = useTheme();
  const { layout, fold, width, height } = useAppWindow();
  // A page with one thing on it takes one half of a half-folded phone: left of the bend, or above it.
  const oneHalf = !fold ? null : layout === 'book' ? { paddingRight: width - fold.x } : { paddingBottom: height - fold.y };
  const { status, viewer, switches, retry } = useSession();
  useEffect(() => { void SystemUI.setBackgroundColorAsync(c.ink); }, [c.ink]);
  useEffect(() => { if (status !== 'starting') void SplashScreen.hideAsync(); }, [status]);
  return (
    <View testID={`layout-${layout}`} style={{ flex: 1, backgroundColor: c.ink }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {status === 'starting' ? null
        : status === 'unreachable' ? <View style={[{ flex: 1, justifyContent: 'center' }, oneHalf]}><Notice icon="warning" title="The collective couldn’t be reached" words="Check your connection and try again." action={{ label: 'Try again', onPress: retry }} /></View>
          : status === 'out' || !viewer ? <SignIn />
            : appOpenFor(switches, viewer) ? <AdaptiveTabs /> : <View style={[{ flex: 1 }, oneHalf]}><NotOpen /></View>}
    </View>
  );
}
