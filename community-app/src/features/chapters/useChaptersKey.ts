import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';

/** Chapters' query key: who is looking, and the preview store's version, so a change shows straight away. */
export function useChaptersKey() {
  const { account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  return [account.id, version] as const;
}
