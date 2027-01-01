/**
 * Small charts for the new Admin Overview (admin_overview_look): a sparkline, a 12-month area line, a 270-degree gauge,
 * a donut with its list, horizontal bars, a funnel and a status strip. Plain SVG drawn from the theme tokens
 * (--color-tungsten, --color-line, --color-muted and so on), so each one follows the light and dark looks with no
 * changes. Every chart says what it shows to screen readers, and each mark carries its value on hover.
 */
import type { ReactNode } from 'react';

const GOLD = 'var(--color-tungsten)';
const GOLD_FILL = 'color-mix(in srgb, var(--color-tungsten) 14%, transparent)';
const fmt = (n: number, locale?: string) => n.toLocaleString(locale);

/** The largest "nice" round number at or above v, for a chart's top line. */
export function niceMax(v: number): number {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

/** Time runs left to right in the charts, in every language; without this Arabic would also swap where labels are anchored. */
const LTR = { direction: 'ltr' } as const;

/** A trend line under a number: area, line and an emphasized last point. Flat when every value is the same. */
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return null;
  const w = 200, h = 40, pad = 4, max = Math.max(...values), min = Math.min(...values), range = max - min || 1, step = w / (values.length - 1);
  const pts = values.map((v, i) => [i * step, max === min ? h / 2 : pad + (h - 2 * pad) * (1 - (v - min) / range)] as const);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const [lx, ly] = pts[pts.length - 1]!;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="mt-3 block h-10 w-full" role="img" aria-label={label}>
      <path d={`${d} L${w} ${h} L0 ${h} Z`} fill={GOLD_FILL} />
      <path d={d} fill="none" stroke={GOLD} strokeWidth={2} vectorEffect="non-scaling-stroke" />
      <circle cx={lx} cy={ly} r={3} fill={GOLD} />
    </svg>
  );
}

/** A filled line over labelled points, with a faint grid and four steps up the side. */
export function AreaLine({ points, label, unit, locale }: { points: { label: string; value: number }[]; label: string; unit: string; locale?: string }) {
  if (points.length < 2) return null;
  const W = 640, H = 230, L = 46, R = 14, T = 12, B = 26, pw = W - L - R, ph = H - T - B, n = points.length;
  const max = niceMax(Math.max(...points.map((p) => p.value)) * 1.05);
  const X = (i: number) => L + (pw * i) / (n - 1);
  const Y = (v: number) => T + ph * (1 - v / max);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p.value).toFixed(1)}`).join(' ');
  const last = points[n - 1]!;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={LTR} className="block h-auto w-full overflow-visible" role="img" aria-label={label}>
      {[0, 1, 2, 3, 4].map((t) => {
        const v = (max * t) / 4;
        return (
          <g key={t}>
            <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke="var(--color-line)" strokeOpacity={0.6} />
            <text x={L - 8} y={Y(v) + 4} textAnchor="end" className="fill-muted text-[11px] tabular-nums">{fmt(Math.round(v), locale)}</text>
          </g>
        );
      })}
      <path d={`${d} L${X(n - 1)} ${Y(0)} L${X(0)} ${Y(0)} Z`} fill={GOLD_FILL} />
      <path d={d} fill="none" stroke={GOLD} strokeWidth={2.2} strokeLinejoin="round" />
      {points.map((p, i) => (
        <g key={p.label + i}>
          {(i % 2 === 0 || i === n - 1) && <text x={X(i)} y={H - 6} textAnchor={i === n - 1 ? 'end' : 'middle'} className="fill-muted text-[11px]">{p.label}</text>}
          <circle cx={X(i)} cy={Y(p.value)} r={i === n - 1 ? 4.5 : 9} fill={i === n - 1 ? GOLD : 'transparent'} stroke={i === n - 1 ? 'var(--color-surface)' : 'none'} strokeWidth={2}>
            <title>{`${p.label}: ${fmt(p.value, locale)} ${unit}`}</title>
          </circle>
        </g>
      ))}
      <title>{`${last.label}: ${fmt(last.value, locale)} ${unit}`}</title>
    </svg>
  );
}

function arc(cx: number, cy: number, r: number, a0: number, a1: number) {
  const p0 = [cx + r * Math.cos(a0), cy + r * Math.sin(a0)] as const, p1 = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)] as const;
  return `M${p0[0].toFixed(2)} ${p0[1].toFixed(2)} A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p1[0].toFixed(2)} ${p1[1].toFixed(2)}`;
}

/** A 270-degree gauge with ticks and a needle; `share` is 0 to 1 and `big` is the text in its middle. */
export function Gauge({ share, big, label }: { share: number; big: string; label: string }) {
  const s = Math.max(0, Math.min(1, Number.isFinite(share) ? share : 0));
  const a0 = Math.PI * 0.75, span = Math.PI * 1.5, a1 = a0 + span * Math.max(s, 0.004);
  return (
    <svg viewBox="0 0 160 136" className="mx-auto block h-auto w-full max-w-[180px] overflow-visible" role="img" aria-label={label}>
      <path d={arc(80, 80, 66, a0, a0 + span)} fill="none" stroke="var(--color-surface-2)" strokeWidth={9} />
      <path d={arc(80, 80, 66, a0, a1)} fill="none" stroke={GOLD} strokeWidth={9} />
      {Array.from({ length: 11 }, (_, i) => {
        const a = a0 + (span * i) / 10, inner = i % 5 === 0 ? 52 : 56;
        return <line key={i} x1={80 + 60 * Math.cos(a)} y1={80 + 60 * Math.sin(a)} x2={80 + inner * Math.cos(a)} y2={80 + inner * Math.sin(a)} stroke="var(--color-muted)" strokeOpacity={0.7} strokeWidth={i % 5 === 0 ? 1.6 : 1} />;
      })}
      <line x1={80} y1={80} x2={80 + 30 * Math.cos(a1)} y2={80 + 30 * Math.sin(a1)} stroke="var(--color-text)" strokeWidth={2} strokeLinecap="round" />
      <circle cx={80} cy={80} r={4.5} fill="var(--color-text)" />
      <text x={80} y={128} textAnchor="middle" className="fill-text font-display text-[26px] font-semibold tabular-nums">{big}</text>
    </svg>
  );
}

/** The colors a donut or strip cycles through: the brand gold, the role-group accents and two quiet tones. */
export const SLICE_COLORS = ['var(--color-tungsten)', 'var(--color-cat-actor)', 'var(--color-cat-artist)', 'var(--color-success)', 'var(--color-danger)', 'var(--color-muted)'];

export interface Slice { key: string; label: string; value: number; color: string }

/** A ring of slices with the total in the middle, and a list beside it with each count and share. */
export function Donut({ slices, center, centerLabel, label, locale }: { slices: Slice[]; center: string; centerLabel: string; label: string; locale?: string }) {
  const total = slices.reduce((n, s) => n + s.value, 0);
  let a = -Math.PI / 2;
  const R = 70, r = 48;
  const p = (rad: number, ang: number) => [80 + rad * Math.cos(ang), 80 + rad * Math.sin(ang)].map((x) => x.toFixed(2)).join(' ');
  return (
    <div className="grid items-center gap-5 sm:grid-cols-[minmax(130px,180px)_1fr]">
      <svg viewBox="0 0 160 160" className="mx-auto block h-auto w-full max-w-[180px]" role="img" aria-label={label}>
        {total === 0 ? <circle cx={80} cy={80} r={59} fill="none" stroke="var(--color-surface-2)" strokeWidth={22} /> : slices.map((s) => {
          const frac = s.value / total, a1 = a + frac * Math.PI * 2, gap = slices.length > 1 ? 0.025 : 0;
          const s0 = a + gap / 2, s1 = Math.max(a1 - gap / 2, s0 + 0.001), large = s1 - s0 > Math.PI ? 1 : 0;
          a = a1;
          if (frac >= 0.9999) return <circle key={s.key} cx={80} cy={80} r={59} fill="none" stroke={s.color} strokeWidth={22}><title>{`${s.label}: ${fmt(s.value, locale)}`}</title></circle>;
          return <path key={s.key} d={`M${p(R, s0)} A${R} ${R} 0 ${large} 1 ${p(R, s1)} L${p(r, s1)} A${r} ${r} 0 ${large} 0 ${p(r, s0)} Z`} fill={s.color}><title>{`${s.label}: ${fmt(s.value, locale)} (${Math.round(frac * 100)}%)`}</title></path>;
        })}
        <text x={80} y={82} textAnchor="middle" className="fill-text font-display text-[28px] font-semibold tabular-nums">{center}</text>
        <text x={80} y={100} textAnchor="middle" className="fill-muted text-[11px]">{centerLabel}</text>
      </svg>
      <ul className="flex min-w-0 flex-col gap-2">
        {slices.map((s) => (
          <li key={s.key} className="grid grid-cols-[10px_1fr_auto_2.5rem] items-center gap-2.5 text-sm">
            <span aria-hidden className="size-2.5 rounded-[1px]" style={{ background: s.color }} />
            <span className="min-w-0 break-words">{s.label}</span>
            <span className="tabular-nums">{fmt(s.value, locale)}</span>
            <span className="text-end text-xs tabular-nums text-muted">{total ? Math.round((s.value / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One gold bar per row, the longest filling its track. */
export function Bars({ rows, locale }: { rows: { key: string; label: string; value: number }[]; locale?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="flex flex-col gap-2.5">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(90px,150px)_1fr_3.25rem] items-center gap-3 text-sm">
          <span className="min-w-0 break-words text-muted">{r.label}</span>
          <span className="h-2 overflow-hidden rounded-[2px] bg-surface-2"><span className="block h-full bg-tungsten" style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <span className="text-end tabular-nums">{fmt(r.value, locale)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Steps that narrow, each a gold bar sized against the first, with its share of the step before. */
export function Funnel({ steps, ofBefore, locale }: { steps: { key: string; label: string; value: number }[]; ofBefore: (pct: number) => ReactNode; locale?: string }) {
  const first = Math.max(1, steps[0]?.value ?? 0);
  return (
    <ol className="flex flex-col gap-2.5">
      {steps.map((s, i) => {
        const before = steps[i - 1]?.value ?? 0;
        return (
          <li key={s.key} className="grid grid-cols-[minmax(110px,170px)_1fr] items-center gap-3.5">
            <span className="text-sm">{s.label}{i > 0 && <small className="block text-xs text-muted">{ofBefore(before ? Math.round((s.value / before) * 100) : 0)}</small>}</span>
            <span className="flex h-9 min-w-[3.5rem] items-center justify-end rounded-[2px] bg-tungsten px-3 font-semibold tabular-nums text-ink" style={{ width: `${Math.max(14, (s.value / first) * 100)}%` }}>{fmt(s.value, locale)}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** One bar split by status, with a legend of counts under it. */
export function StatusStrip({ parts, label, locale }: { parts: Slice[]; label: string; locale?: string }) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  return (
    <div>
      <div className="flex h-3.5 gap-0.5 overflow-hidden rounded-[2px] bg-surface-2" role="img" aria-label={label}>
        {total > 0 && parts.filter((p) => p.value > 0).map((p) => <span key={p.key} className="h-full" style={{ flex: p.value, background: p.color }} title={`${p.label}: ${fmt(p.value, locale)}`} />)}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
        {parts.map((p) => (
          <li key={p.key} className="inline-flex items-center gap-2 text-sm text-muted">
            <span aria-hidden className="size-2.5 rounded-[1px]" style={{ background: p.color }} />{p.label} <b className="font-semibold tabular-nums text-text">{fmt(p.value, locale)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface StackPart { key: string; label: string; color: string }
export interface StackRow { key: string; label: string; values: Record<string, number> }

/** Bars split into coloured parts (members, events, projects...), with a legend of the parts that have any. */
export function StackedBars({ rows, parts, locale }: { rows: StackRow[]; parts: StackPart[]; locale?: string }) {
  const total = (r: StackRow) => parts.reduce((n, p) => n + (r.values[p.key] ?? 0), 0);
  const max = Math.max(1, ...rows.map(total));
  const shown = parts.filter((p) => rows.some((r) => (r.values[p.key] ?? 0) > 0));
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted">
        {shown.map((p) => (
          <li key={p.key} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: p.color }} />
            {p.label} <span className="tabular-nums text-text">{fmt(rows.reduce((n, r) => n + (r.values[p.key] ?? 0), 0), locale)}</span>
          </li>
        ))}
      </ul>
      <ul className="flex flex-col gap-2.5">
        {rows.map((r) => {
          const sum = total(r);
          const title = shown.filter((p) => r.values[p.key]).map((p) => `${p.label} ${fmt(r.values[p.key]!, locale)}`).join(', ');
          return (
            <li key={r.key} className="grid grid-cols-[minmax(90px,150px)_1fr_3.25rem] items-center gap-3 text-sm">
              <span className="min-w-0 break-words text-muted">{r.label}</span>
              <span role="img" aria-label={`${r.label}: ${title}`} title={title} className="flex h-2 overflow-hidden rounded-[2px] bg-surface-2">
                <span className="flex h-full" style={{ width: `${(sum / max) * 100}%` }}>
                  {shown.map((p) => (r.values[p.key] ? <span key={p.key} className="block h-full" style={{ width: `${(r.values[p.key]! / sum) * 100}%`, background: p.color }} /> : null))}
                </span>
              </span>
              <span className="text-end tabular-nums">{fmt(sum, locale)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
