import { Fragment } from 'react';
import { ButtonLink, EmptyState, Icon } from '@/design-system';
import type { CompanyKind, PaidOnTime, ReportCardAccess, ReportCardCompany } from '@/core/reportCard';
import { fmtNumber, t as tr, useT } from '@/core/i18n';

/** Kinds of company and "paid on time" answers in the member's language (call while rendering). */
export const kindName = (k: CompanyKind | string): string => tr(`reportCard:Kind.${k}`, { defaultValue: tr('reportCard:Kind.company') });
export const kindPlural = (k: CompanyKind): string => tr(`reportCard:KindPlural.${k}`);
export const paidName = (p: PaidOnTime): string => tr(`reportCard:Paid.${p}`);
const oneDecimal = (n: number) => fmtNumber(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Members only; while the module is off, only the Super Admin sees it, with a note. */
export function ReportCardGate({ access, children }: { access: ReportCardAccess | undefined; children: React.ReactNode }) {
  const { t } = useT('reportCard');
  if (!access) return null;
  if (!access.visible) {
    return access.on
      ? <EmptyState page title={t('Gate.signInTitle')} action={<ButtonLink to="/sign-in" variant="secondary">{t('Gate.signIn')}</ButtonLink>}>{t('Gate.signInHelp')}</EmptyState>
      : <EmptyState page title={t('Gate.unavailable')} action={<ButtonLink to="/resources" variant="secondary">{t('Gate.library')}</ButtonLink>}>{t('Gate.unavailableHelp')}</EmptyState>;
  }
  return (
    <>
      {!access.on && (
        <div role="note" className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
          <Icon name="lock" className="size-4 text-tungsten" />
          <span className="min-w-0 flex-1 break-words">{t('Gate.off')}</span>
          <ButtonLink to="/admin?tab=modules" variant="secondary" className="px-3 py-1.5 text-xs">{t('Gate.adminModules')}</ButtonLink>
        </div>
      )}
      {children}
    </>
  );
}

/** Gold stars for a score out of five, read out as a number. */
export function Stars({ value, className = '' }: { value: number | null; className?: string }) {
  const { t } = useT('reportCard');
  if (value === null) return <span className={`text-sm text-muted ${className}`}>{t('Stars.none')}</span>;
  const full = Math.round(value);
  return (
    <span className={`inline-flex items-center gap-1 ${className}`} role="img" aria-label={t('Stars.label', { value })}>
      <span aria-hidden className="tracking-tight text-tungsten">{'★'.repeat(full)}<span className="text-line">{'★'.repeat(5 - full)}</span></span>
      <span aria-hidden className="text-sm text-muted">{oneDecimal(value)}</span>
    </span>
  );
}

/** Pick 1 to 5 stars. */
export function StarInput({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const { t } = useT('reportCard');
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="label-caps text-muted">{label}</legend>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className="cursor-pointer">
            <input type="radio" name={label} value={n} checked={value === n} onChange={() => onChange(n)} aria-label={t('StarInput.stars', { count: n })} className="peer sr-only" />
            <span aria-hidden className={`text-2xl leading-none peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-tungsten ${n <= value ? 'text-tungsten' : 'text-line hover:text-tungsten/60'}`}>★</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The scores members see on a listing. */
export function ScoreLine({ company: c }: { company: ReportCardCompany }) {
  const { t } = useT('reportCard');
  const bits = [
    t('ScoreLine.reviews', { count: c.reviewCount }),
    c.paidOnTimePct !== null ? t('ScoreLine.paidOnTime', { pct: c.paidOnTimePct }) : null,
    c.wouldWorkAgainPct !== null ? t('ScoreLine.workAgain', { pct: c.wouldWorkAgainPct }) : null,
    c.avgTransparency !== null ? t('ScoreLine.transparency', { score: oneDecimal(c.avgTransparency) }) : null,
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
            {items.length > 0 && <ul className="ms-5 list-disc space-y-1">{items.map((l, j) => <li key={j}>{l.slice(2)}</li>)}</ul>}
          </Fragment>
        );
      })}
    </div>
  );
}
