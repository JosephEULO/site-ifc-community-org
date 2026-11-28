import clsx from 'clsx';
import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';

/**
 * One line of text that never wraps and is never cut short (Joey, Nov 27: "Nothing gets cut short"). When the full text
 * is too wide for its line it shows the short form if there is one (a role's short title, like DoP), with the full text
 * on hover and for screen readers; if that still doesn't fit, the text gets a little smaller until it does.
 */
export function FitLine({ text, short, to, label, className }: { text: string; short?: string; to?: string; label?: string; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [width, setWidth] = useState(0);
  // A new text or width starts again from the full text at its own size.
  const key = `${text}\u0000${short ?? ''}\u0000${width}`;
  const [fit, setFit] = useState<{ key: string; useShort: boolean; px: number | null; wrap?: boolean }>({ key, useShort: false, px: null });
  const cur = fit.key === key ? fit : { key, useShort: false, px: null, wrap: false };

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || cur.wrap || !el.clientWidth || el.scrollWidth <= el.clientWidth + 0.5) return;
    if (!cur.useShort && short) { setFit({ ...cur, useShort: true }); return; }
    const natural = cur.px ?? parseFloat(getComputedStyle(el).fontSize);
    if (!natural) return;
    // Scaled to the room there is, rounded down; the next pass catches rounding. Below 9px it would be too small to
    // read, so at 9px a line that still doesn't fit wraps rather than running past the card (code check L2).
    const next = Math.floor(natural * (el.clientWidth / el.scrollWidth) * 4) / 4;
    if (next < 9) setFit({ ...cur, px: 9, wrap: true });
    else if (next < natural) setFit({ ...cur, px: next });
  }, [cur.key, cur.useShort, cur.px, short]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)));
    ro.observe(el);
    // Web fonts change the width once they arrive.
    void document.fonts?.ready.then(() => setWidth((w) => w + 0.001));
    return () => ro.disconnect();
  }, []);

  const shown = cur.useShort && short ? <abbr title={text} className="no-underline">{short}</abbr> : text;
  return (
    <p ref={ref} className={clsx('w-full overflow-visible', cur.wrap ? 'break-words' : 'whitespace-nowrap', className)} style={cur.px ? { fontSize: `${cur.px}px` } : undefined}>
      {to ? <Link to={to} aria-label={label} className="hover:text-tungsten hover:underline focus-visible:underline">{shown}</Link> : shown}
    </p>
  );
}
