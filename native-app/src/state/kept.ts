/** The two things the app keeps on the phone, in its own keychain and nowhere else: the session token and light or dark. */
import * as SecureStore from 'expo-secure-store';
export type Kept = 'ifc.session' | 'ifc.theme';
export const read = (key: Kept) => SecureStore.getItemAsync(key).catch(() => null);
export const keep = (key: Kept, value: string) => SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
export const forget = (key: Kept) => SecureStore.deleteItemAsync(key).catch(() => undefined);
