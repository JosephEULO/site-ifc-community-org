/**
 * The print layout: real-size sheets in a layer only the printer sees (window.print, then "Save as PDF" in the
 * print dialog for a PDF). Fronts on one page, backs on the next with each row mirrored, for double-sided printing.
 */
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import type { PassSize } from './BackstagePass';

export type Paper = 'letter' | 'a4';

const PAGE: Record<Paper, { w: number; h: number }> = { letter: { w: 8.5, h: 11 }, a4: { w: 8.27, h: 11.69 } };
/** Passes per sheet: 4 × 3 six to a portrait page, 3 × 4 six to a landscape page, 4 × 6 two to a portrait page. */
export const LAYOUT: Record<PassSize, { cols: number; rows: number; w: number; h: number; landscape: boolean }> = {
  s43: { cols: 2, rows: 3, w: 4, h: 3, landscape: false },
  s34: { cols: 3, rows: 2, w: 3, h: 4, landscape: true },
  s46: { cols: 2, rows: 1, w: 4, h: 6, landscape: false },
};

export function pageSize(paper: Paper, size: PassSize) {
  const p = PAGE[paper];
  return LAYOUT[size].landscape ? { w: p.h, h: p.w } : p;
}

export function chunk<T>(items: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n));
  return out;
}

/** Back pages swap each row left to right, so a back lands behind its own front when the sheet flips. */
export function mirrorRows<T>(cells: (T | null)[], cols: number): (T | null)[] {
  const padded = [...cells];
  while (padded.length % cols) padded.push(null);
  return chunk(padded, cols).flatMap((row) => [...row].reverse());
}

export function Sheet({ paper, size, children, note }: { paper: Paper; size: PassSize; children: ReactNode[]; note?: string }) {
  const page = pageSize(paper, size);
  const l = LAYOUT[size];
  const gridW = l.cols * l.w;
  const gridH = l.rows * l.h;
  return (
    <div className="ifc-sheet" style={{ width: `${page.w}in`, height: `${page.h}in` }}>
      {note && <div className="note" style={{ left: `${(page.w - gridW) / 2}in`, top: `${Math.max(0.15, (page.h - gridH) / 2 - 0.3)}in` }}>{note}</div>}
      <div className="ifc-sheet-grid" style={{ left: `${(page.w - gridW) / 2}in`, top: `${(page.h - gridH) / 2}in`, gridTemplateColumns: `repeat(${l.cols}, ${l.w}in)`, gridTemplateRows: `repeat(${l.rows}, ${l.h}in)` }}>
        {children.map((c, i) => <div key={i} className="cell">{c}</div>)}
      </div>
    </div>
  );
}

/** Mounted only while printing, so the page's own @page size never leaks into other screens. */
export function PrintLayer({ paper, landscape, children }: { paper: Paper; landscape: boolean; children: ReactNode }) {
  return createPortal(
    <div className="ifc-print-root">
      {/* i18n-ignore: CSS, not wording */}
      <style>{`@page { size: ${paper === 'a4' ? 'A4' : 'letter'} ${landscape ? 'landscape' : 'portrait'}; margin: 0; }`}</style>
      {children}
    </div>,
    document.body,
  );
}
