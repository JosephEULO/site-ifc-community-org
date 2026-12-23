import clsx from 'clsx';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Someone else's picture in a call (MSG-004). It fills its place without stretching. A person on an upright phone sends a
 * tall picture: filling a wide 16:9 place with it would cut their face away, so it is shown whole on the dark background.
 */
export function fitFor(video: { width: number; height: number }, place: { width: number; height: number }): 'cover' | 'contain' {
  return video.width > 0 && video.height > video.width && place.width > place.height ? 'contain' : 'cover';
}

export function CallVideo({ stream, label, muted, className }: { stream: MediaStream; label: string; muted?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [fit, setFit] = useState<'cover' | 'contain'>('cover');
  const measure = useCallback(() => {
    const el = ref.current;
    if (el) setFit(fitFor({ width: el.videoWidth, height: el.videoHeight }, { width: el.clientWidth, height: el.clientHeight }));
  }, []);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  useEffect(() => {
    // The window changes shape when a phone is turned.
    window.addEventListener('resize', measure);
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (ref.current) watch?.observe(ref.current);
    return () => { window.removeEventListener('resize', measure); watch?.disconnect(); };
  }, [measure]);
  return (
    <video ref={ref} autoPlay playsInline muted={muted} aria-label={label} onLoadedMetadata={measure} onResize={measure}
      className={clsx(fit === 'contain' ? 'object-contain' : 'object-cover', className)} />
  );
}
