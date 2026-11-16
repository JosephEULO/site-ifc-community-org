import { Fragment } from 'react';
import { ButtonLink, EmptyState, Icon } from '@/design-system';
import type { ReportCardAccess, ReportCardCompany } from '@/core/reportCard';

/** Members only; while the module is off, only the Super Admin sees it, with a note. */
export function ReportCardGate({ access, children }: { access: ReportCardAccess | undefined; children: React.ReactNode }) {
  if (!access) return null;
  if (!access.visible) {
    return access.on
      ? <EmptyState page title="Sign in to see the report card" action={<ButtonLink to="/sign-in" variant="secondary">Sign in</ButtonLink>}>Members rate the distributors and festivals they’ve worked with.</EmptyState>
      : <EmptyState page title="This page isn’t available" action={<ButtonLink to="/resources" variant="secondary">Resource library</ButtonLink>}>It may have moved, or it isn’t open right now.</EmptyState>;
  }
  return (
    <>
      {!access.on && (
        <div role="note" className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
          <Icon name="lock" className="size-4 text-tungsten" />
          <span className="flex-1">The distributor report card is switched off. Only you can see it; members see nothing until you switch it on.</span>
          <ButtonLink to="/admin?tab=modules" variant="secondary" className="px-3 py-1.5 text-xs">Admin, Modules</ButtonLink>
        </div>
      )}
      {children}
    </>
  );
}

/** Gold stars for a score out of five, read out as a number. */
export function Stars({ value, className = '' }: { value: number | null; className?: string }) {
  if (value === null) return <span className={`text-sm text-muted ${className}`}>No ratings yet</span>;
  const full = Math.round(value);
  return (
    <span className={`inline-flex items-center gap-1 ${className}`} role="img" aria-label={`${value} out of 5 stars`}>
      <span aria-hidden className="tracking-tight text-tungsten">{'★'.repeat(full)}<span className="text-line">{'★'.repeat(5 - full)}</span></span>
      <span aria-hidden className="text-sm text-muted">{value.toFixed(1)}</span>
    </span>
  );
}

/** Pick 1 to 5 stars. */
export function StarInput({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="label-caps text-muted">{label}</legend>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className="cursor-pointer">
            <input type="radio" name={label} value={n} checked={value === n} onChange={() => onChange(n)} aria-label={`${n} ${n === 1 ? 'star' : 'stars'}`} className="peer sr-only" />
            <span aria-hidden className={`text-2xl leading-none peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-tungsten ${n <= value ? 'text-tungsten' : 'text-line hover:text-tungsten/60'}`}>★</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The scores members see on a listing. */
export function ScoreLine({ company: c }: { company: ReportCardCompany }) {
  const bits = [
    `${c.reviewCount} ${c.reviewCount === 1 ? 'review' : 'reviews'}`,
    c.paidOnTimePct !== null ? `${c.paidOnTimePct}% paid on time` : null,
    c.wouldWorkAgainPct !== null ? `${c.wouldWorkAgainPct}% would work again` : null,
    c.avgTransparency !== null ? `transparency ${c.avgTransparency.toFixed(1)}/5` : null,
  ].filter(Boolean);
  return <p className="text-xs text-muted">{bits.join(' · ')}</p>;
}

/** The team's guide: "## " lines are headings, "- " lines are lists, the rest are paragraphs. */
export function GuideText({ body, limit }: { body: string; limit?: number }) {
  const blocks = body.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).slice(0, limit);
  return (
    <div className="flex flex-col gap-3 text-sm text-text/90">
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        const heading = lines[0]!.startsWith('## ') ? lines.shift()!.slice(3) : null;
        const items = lines.filter((l) => l.startsWith('- '));
        const prose = lines.filter((l) => !l.startsWith('- ')).join(' ').trim();
        return (
          <Fragment key={i}>
            {heading && <h3 className="font-display text-lg text-text">{heading}</h3>}
            {prose && <p>{prose}</p>}
            {items.length > 0 && <ul className="ml-5 list-disc space-y-1">{items.map((l, j) => <li key={j}>{l.slice(2)}</li>)}</ul>}
          </Fragment>
        );
      })}
    </div>
  );
}
