import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { WriteResult } from '@/core/profile/schema';
import { useSession } from '@/core/auth/session';

/** Runs an admin write, refreshes every screen on success, and keeps the error to show. */
export function useAdminMutation<A, T>(fn: (args: A) => Promise<WriteResult<T>>, onDone?: (value: T) => void) {
  const bumpStore = useSession((s) => s.bumpStore);
  const queryClient = useQueryClient();
  const [errors, setErrors] = useState<string[]>([]);
  const mutation = useMutation({
    mutationFn: fn,
    onSuccess: async (result) => {
      if (!result.ok) return setErrors(result.errors);
      setErrors([]);
      bumpStore();
      await queryClient.invalidateQueries();
      onDone?.(result.value);
    },
  });
  return { run: mutation.mutate, pending: mutation.isPending, errors, clearErrors: () => setErrors([]) };
}
