/** The call buttons' line icons. */
const PATHS = {
  phone: 'M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z',
  video: 'M3 7h12v10H3zM15 10.5l6-3.5v10l-6-3.5',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6',
  add: 'M10 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM3.5 19.5a6.5 6.5 0 0 1 13 0M19 8v6M16 11h6',
  screen: 'M3 5h18v11H3zM8.5 20h7M12 16v4M12 13V8.5M9.75 10.5 12 8.25l2.25 2.25',
  slash: 'M4 4l16 16',
} as const;
export function CallIcon({ name, off = false, className }: { name: 'phone' | 'video' | 'mic' | 'add' | 'screen'; off?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <path d={PATHS[name]} />
      {off && <path d={PATHS.slash} />}
    </svg>
  );
}
