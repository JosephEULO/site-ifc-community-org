import { useEffect, useState } from 'react';

/** Narrower than Tailwind's sm (640px): the phone layouts. */
export const PHONE_QUERY = '(max-width: 639.98px)';

/** Narrower than Tailwind's lg (1024px): phones and upright tablets, where Home is one column. */
export const ONE_COLUMN_QUERY = '(max-width: 1023.98px)';

const matches = (query: string) => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;

/**
 * Whether a media query matches now, following it as the window changes. Read on the first render, so the right layout
 * draws at once (no jump). Without matchMedia (tests, old browsers) it is false.
 */
export function useMediaQuery(query: string): boolean {
  const [on, setOn] = useState(() => matches(query));
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const change = () => setOn(mq.matches);
    change();
    mq.addEventListener?.('change', change);
    return () => mq.removeEventListener?.('change', change);
  }, [query]);
  return on;
}

/** True where Home is one column (narrower than 1024px). */
export const useOneColumn = () => useMediaQuery(ONE_COLUMN_QUERY);
/** True on a phone (narrower than 640px). */
export const usePhone = () => useMediaQuery(PHONE_QUERY);
