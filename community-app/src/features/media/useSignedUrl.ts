import { useEffect, useState } from 'react';
import { getSignedUrlCache } from '@/core/api';

/**
 * A time-limited link to a private image (post pictures, portfolio stills), renewed before it runs out
 * while the picture is on screen. Undefined until the first link arrives, or when it can't be had.
 */
export function useSignedUrl(bucket: string, path: string | undefined): { url?: string; failed: boolean } {
  const [state, setState] = useState<{ key?: string; url?: string; failed: boolean }>({ failed: false });
  const key = path ? `${bucket}/${path}` : undefined;
  useEffect(() => {
    if (!path) return undefined;
    return getSignedUrlCache().watch(bucket, path, (url) => setState({ key: `${bucket}/${path}`, url, failed: false }), () => setState({ key: `${bucket}/${path}`, failed: true }));
  }, [bucket, path]);
  return state.key === key ? { url: state.url, failed: state.failed } : { failed: false };
}
