import { useAfterWrite } from '@/core/useAfterWrite';

/** After a picture changes, refresh every view that shows it. */
export function useRefreshAfterPicture() {
  const afterWrite = useAfterWrite();
  return async <T extends { ok: boolean }>(result: T): Promise<T> => {
    if (result.ok) {
      await afterWrite();
    }
    return result;
  };
}
