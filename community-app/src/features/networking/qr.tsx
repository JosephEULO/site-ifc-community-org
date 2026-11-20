import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

/** White modules around the code, as the QR standard asks. */
export const QUIET = 4;

/**
 * A QR code drawn as crisp squares (medium error correction, so it still scans through a plastic badge holder), with
 * the standard quiet zone of four white modules on every side (Governor, report 42).
 */
export function QrCode({ value, className, label }: { value: string; className?: string; label: string }) {
  const path = useMemo(() => {
    const q = qrcode(0, 'M');
    try {
      q.addData(value);
      q.make();
    } catch {
      // Too long for a QR code (code check, Low 4): draw nothing rather than break the page.
      return null;
    }
    const n = q.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { d, n };
  }, [value]);
  if (!path) return null;
  return (
    <svg viewBox={`-${QUIET} -${QUIET} ${path.n + 2 * QUIET} ${path.n + 2 * QUIET}`} shapeRendering="crispEdges" role="img" aria-label={label} className={className}>
      <rect x={-QUIET} y={-QUIET} width={path.n + 2 * QUIET} height={path.n + 2 * QUIET} fill="#fff" />
      <path d={path.d} fill="#000" />
    </svg>
  );
}
