import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { refreshAfterWrite } from './queryClient';

/** After a write, refresh what's on screen once and wait for it. See refreshAfterWrite(). */
export function useAfterWrite() {
  const queryClient = useQueryClient();
  return (keep?: (key: QueryKey) => boolean) => refreshAfterWrite(queryClient, keep);
}
