import clsx from 'clsx';
import { useSignedUrl } from '@/features/media/useSignedUrl';

/** One photo from the private storage, through a signed link. A plain frame shows while it loads, or when it can't be had. */
export function PhotoPicture({ photo, alt, className, eager = false }: { photo: { path: string; src?: string }; alt: string; className?: string; eager?: boolean }) {
  const signed = useSignedUrl('portfolio', photo.src ? undefined : photo.path);
  const url = photo.src ?? signed.url;
  if (!url) return <span role="img" aria-label={alt} className={clsx('block bg-surface-2', className)} />;
  return <img src={url} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" draggable={false} className={className} />;
}
