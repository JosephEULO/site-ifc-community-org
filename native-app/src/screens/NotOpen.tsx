import { Linking, View } from 'react-native';
import { useSession } from '@/state/session';
import { Button } from '@/ui/controls';
import { Notice } from '@/ui/Notice';
import { WEBSITE } from './You';

/** The app's own switch is off (its safe start) and this member isn't a Super Admin. */
export function NotOpen() {
  const { signOut } = useSession();
  return (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
      <Notice title="The app isn’t open yet" words="You’re signed in, and everything is waiting for you on the website." action={{ label: 'Open the website', onPress: () => void Linking.openURL(WEBSITE) }} />
      <Button kind="quiet" label="Sign out" onPress={() => void signOut()} />
    </View>
  );
}
