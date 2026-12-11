import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { WriteResult } from '@/core/profile/schema';
import { useAfterWrite } from '@/core/useAfterWrite';
import { t } from '@/core/i18n';

/** Runs an admin write, refreshes every screen on success, and keeps the error to show. */
export function useAdminMutation<A, T>(fn: (args: A) => Promise<WriteResult<T>>, onDone?: (value: T) => void) {
  const afterWrite = useAfterWrite();
  const [errors, setErrors] = useState<string[]>([]);
  const mutation = useMutation({
    mutationFn: fn,
    onSuccess: async (result) => {
      if (!result.ok) return setErrors(result.errors);
      setErrors([]);
      await afterWrite();
      onDone?.(result.value);
    },
    // A write that throws (a network failure, a refusal turned into an error) says so instead of failing silently
    // (code check M9).
    onError: (e) => setErrors([e instanceof Error && e.message ? e.message : t('common:error')]),
  });
  return { run: mutation.mutate, pending: mutation.isPending, errors, clearErrors: () => setErrors([]) };
}
