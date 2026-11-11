import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/core/auth/session';

/** After a picture changes, refresh every view that shows it. */
export function useRefreshAfterPicture() {
  const queryClient = useQueryClient();
  const bump = useSession((s) => s.bumpStore);
  return async <T extends { ok: boolean }>(result: T): Promise<T> => {
    if (result.ok) {
      bump();
      await queryClient.invalidateQueries();
    }
    return result;
  };
}
