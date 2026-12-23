import { Icon } from '@/design-system';

/**
 * The still frame shown where a camera or meeting picture will be. It is dark in every theme, so it always uses the dark
 * theme's colours (data-theme on the frame itself): with the page's own, a light theme put near-black text on it.
 * 16:9, and taller when a phone needs the room (hiding the overflow would stop it growing and cut the button off).
 */
export function DarkFrame({ title, note, children }: { title: string; note?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div data-theme="dark" className="ifc-card grid aspect-video place-items-center rounded-[var(--radius-card)] border border-line bg-surface bg-[linear-gradient(135deg,#2a2118,#0b0b0d)] p-6 text-center text-text">
      <span className="flex flex-col items-center gap-3">
        <Icon name="film" className="size-8 text-muted" />
        <span className="font-display text-xl">{title}</span>
        {note && <span className="max-w-sm text-sm text-muted" role="status">{note}</span>}
        {children}
      </span>
    </div>
  );
}
