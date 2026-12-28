import { useEffect, useState } from 'react';
import { getSignedUrlCache } from '@/core/api';
import { useViewAsStore } from '@/core/viewAs';

/**
 * A time-limited link to a private image (post pictures, portfolio stills), renewed before it runs out
 * while the picture is on screen. Undefined until the first link arrives, or when it can't be had.
 */
export function useSignedUrl(bucket: string, path: string | undefined): { url?: string; failed: boolean } {
  const [state, setState] = useState<{ key?: string; url?: string; failed: boolean }>({ failed: false });
  // Viewing the site as a member level asks again, as that level (a Super Admin's link is never kept on screen).
  const level = useViewAsStore((s) => s.tier) ?? '';
  const key = path ? `${level}|${bucket}/${path}` : undefined;
  useEffect(() => {
    if (!path) return undefined;
    const k = `${level}|${bucket}/${path}`;
    return getSignedUrlCache().watch(bucket, path, (url) => setState({ key: k, url, failed: false }), () => setState({ key: k, failed: true }));
  }, [bucket, path, level]);
  return state.key === key ? { url: state.url, failed: state.failed } : { failed: false };
}
