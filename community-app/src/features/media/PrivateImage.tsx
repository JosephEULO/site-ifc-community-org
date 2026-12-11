import clsx from 'clsx';
import type { MockStill } from '@/core/types';
import { Still } from '@/design-system';
import { useSignedUrl } from './useSignedUrl';

/**
 * A picture from private storage, shown through a signed link (WebP). The post's gradient still shows while the link loads, or if the reader may no longer see it.
 */
export function PrivateImage({ bucket, path, alt, still, className }: { bucket: 'post-images' | 'portfolio'; path: string; alt: string; still: MockStill; className?: string }) {
  const webp = useSignedUrl(bucket, path);
  if (!webp.url) {
    return <Still still={{ ...still, alt }} className={className} />;
  }
  return (
    <img src={webp.url} alt={alt} loading="lazy" className={clsx(className)} />
  );
}
