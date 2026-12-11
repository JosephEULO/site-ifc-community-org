import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  COMPANY_KINDS, deleteReportCardReview, getReportCardCompany, listReportCardReviews, saveReportCardReview, setReportCardReviewHidden,
  updateReportCardCompany,
  type CompanyKind, type PaidOnTime, type ReportCardCompany, type ReportCardReview,
} from '@/core/reportCard';
import { timeAgo } from '@/core/format';
import { useT } from '@/core/i18n';
import { Avatar, Button, ButtonLink, Card, EmptyState, ErrorList, fieldLabelClass, inputClass, Notice, Skeleton } from '@/design-system';
import { kindName, paidName, ReportCardGate, ScoreLine, StarInput, Stars } from './ReportCardParts';
import { useReportCard } from './useReportCard';

/** One company on the report card: its scores, members' reviews, and the member's own review form. */
export function ReportCardCompanyPage() {
  const { slug = '' } = useParams();
  const { viewer, key, access, loading } = useReportCard();
  const { t } = useT('reportCard');
  const company = useQuery({ queryKey: ['report-card', 'company', slug, ...key], queryFn: () => getReportCardCompany(viewer, slug), enabled: Boolean(access?.visible) });
  const reviews = useQuery({ queryKey: ['report-card', 'reviews', company.data?.id, ...key], queryFn: () => listReportCardReviews(viewer, company.data!.id), enabled: Boolean(company.data) });
  const [editingListing, setEditingListing] = useState(false);
  if (loading || (access?.visible && company.isLoading)) return <Skeleton className="h-96" />;
  const c = company.data;
  const mine = reviews.data?.find((r) => r.mine);
  const others = (reviews.data ?? []).filter((r) => !r.mine);
  return (
    <ReportCardGate access={access}>
      {!c ? <EmptyState page title={t('Company.notListed')} action={<ButtonLink to="/resources/report-card" variant="secondary">{t('Page.title')}</ButtonLink>}>{t('Company.notListedHelp')}</EmptyState> : (
        <div className="flex flex-col gap-6">
          <p className="text-sm"><Link to="/resources/report-card" className="text-muted hover:text-tungsten">{t('Page.title')}</Link></p>
          <header className="flex flex-col gap-2">
            <p className="label-caps text-tungsten">{c.hidden ? t('Company.kindHidden', { kind: kindName(c.kind) }) : kindName(c.kind)}</p>
            <h1 className="font-display text-4xl leading-tight sm:text-5xl">{c.name}</h1>
            <Stars value={c.avgStars} className="text-lg" />
            <ScoreLine company={c} />
            {c.website && <a href={c.website} target="_blank" rel="noopener noreferrer nofollow" className="self-start text-sm text-tungsten hover:underline">{t('Listing.website')}</a>}
            {access?.staff && !editingListing && <Button type="button" variant="ghost" className="self-start px-3 py-1.5" onClick={() => setEditingListing(true)}>{t('Company.editListing')}</Button>}
            {editingListing && <ListingEditor company={c} onDone={() => setEditingListing(false)} />}
          </header>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
            <section aria-labelledby="rc-reviews" className="flex flex-col gap-4">
              <h2 id="rc-reviews" className="font-display text-2xl">{t('Company.reviews')}</h2>
              {reviews.isLoading ? <Skeleton className="h-40" /> : (mine || others.length) ? (
                <ul className="flex flex-col gap-3">
                  {[...(mine ? [mine] : []), ...others].map((r) => <li key={r.id}><ReviewCard review={r} staff={Boolean(access?.staff)} /></li>)}
                </ul>
              ) : <EmptyState level="h3" title={t('Company.noReviews')}>{t('Company.beFirst')}</EmptyState>}
            </section>
            {access?.canReview && <aside id="write"><ReviewForm company={c} mine={mine} /></aside>}
          </div>
        </div>
      )}
    </ReportCardGate>
  );
}

function ReviewCard({ review: r, staff }: { review: ReportCardReview; staff: boolean }) {
  const { viewer, refresh } = useReportCard();
  const [reason, setReason] = useState('');
  const [hiding, setHiding] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const { t } = useT('reportCard');
  const who = r.author ? r.author.displayName : t('Review.aMember');
  return (
    <Card as="article" className={`flex flex-col gap-2 p-5 ${r.hidden ? 'opacity-80' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          {r.author ? <Link to={`/members/${r.author.handle}`} className="flex items-center gap-2 hover:text-tungsten"><Avatar member={r.author} size="sm" /><span className="font-medium">{who}</span></Link> : <span className="font-medium">{who}</span>}
          {r.mine && <span className="text-xs text-tungsten">{t('Review.yours')}</span>}
        </div>
        <Stars value={r.stars} />
      </div>
      <p className="text-xs text-muted">
        {paidName(r.paidOnTime)} · {r.wouldWorkAgain ? t('Review.again') : t('Review.notAgain')} · {t('Review.transparency', { score: r.transparency })}
        {r.yearWorked ? ` · ${t('Review.year', { year: r.yearWorked })}` : ''} · {timeAgo(r.createdAt)}
      </p>
      <p className="whitespace-pre-wrap text-sm text-text/90">{r.body}</p>
      {!r.showName && (r.mine || staff) && <p className="text-xs text-muted">{t('Review.shownAs')}</p>}
      {r.hidden && <Notice>{r.hiddenReason ? t('Review.hiddenWhy', { reason: r.hiddenReason }) : t('Review.hidden')}</Notice>}
      <ErrorList errors={errors} />
      <div className="flex flex-wrap items-center gap-2">
        {staff && (r.hidden ? (
          <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={async () => { const x = await setReportCardReviewHidden(viewer, r.id, false); setErrors(x.ok ? [] : x.errors); void refresh(); }}>{t('Review.showAgain')}{" "}<span className="sr-only">{t('Review.by', { name: who })}</span></Button>
        ) : hiding ? (
          <>
            <label className="flex-1"><span className="sr-only">{t('Review.whyHidden')}</span>
              <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder={t('Review.whyHidden')} className={inputClass} />
            </label>
            <Button type="button" variant="secondary" className="px-3 py-1.5" onClick={async () => { const x = await setReportCardReviewHidden(viewer, r.id, true, reason); setErrors(x.ok ? [] : x.errors); setHiding(false); void refresh(); }}>{t('Review.hideReview')}</Button>
            <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => setHiding(false)}>{t('common:cancel')}</Button>
          </>
        ) : (
          <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => setHiding(true)}>{t('Review.hide')}{" "}<span className="sr-only">{t('Review.by', { name: who })}</span></Button>
        ))}
        {(r.mine || staff) && (
          <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={async () => {
            if (!window.confirm(r.mine ? t('Review.confirmDeleteMine') : t('Review.confirmDelete', { name: who }))) return;
            const x = await deleteReportCardReview(viewer, r.id); setErrors(x.ok ? [] : x.errors); void refresh();
          }}>{t('common:delete')}{" "}<span className="sr-only">{t('Review.by', { name: who })}</span></Button>
        )}
      </div>
    </Card>
  );
}

const PAID_CHOICES: PaidOnTime[] = ['yes', 'late', 'never', 'not_applicable'];

function ReviewForm({ company, mine }: { company: ReportCardCompany; mine: ReportCardReview | undefined }) {
  const { viewer, refresh } = useReportCard();
  const [stars, setStars] = useState(mine?.stars ?? 0);
  const [transparency, setTransparency] = useState(mine?.transparency ?? 0);
  const [paidOnTime, setPaidOnTime] = useState<PaidOnTime>(mine?.paidOnTime ?? 'yes');
  const [wouldWorkAgain, setWouldWorkAgain] = useState<boolean | null>(mine ? mine.wouldWorkAgain : null);
  const [body, setBody] = useState(mine?.body ?? '');
  const [year, setYear] = useState(mine?.yearWorked ? String(mine.yearWorked) : '');
  const [showName, setShowName] = useState(mine?.showName ?? true);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const { t } = useT('reportCard');
  return (
    <Card as="section" aria-labelledby="rc-write" className="flex flex-col gap-4 p-5">
      <h2 id="rc-write" className="font-display text-2xl">{mine ? t('Form.editTitle') : t('Form.writeTitle')}</h2>
      <form className="flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        if (wouldWorkAgain === null) return setErrors([t('Form.needAgain')]);
        setBusy(true);
        const r = await saveReportCardReview(viewer, company.id, { stars, transparency, paidOnTime, wouldWorkAgain, body, yearWorked: year.trim() ? Number(year) : null, showName });
        setBusy(false);
        setErrors(r.ok ? [] : r.errors); setSaved(r.ok);
        if (r.ok) void refresh();
      }}>
        <StarInput label={t('Form.overall')} value={stars} onChange={setStars} />
        <StarInput label={t('Form.transparency')} value={transparency} onChange={setTransparency} />
        <label className={fieldLabelClass}>{t('Form.paid')}
          <select value={paidOnTime} onChange={(e) => setPaidOnTime(e.target.value as PaidOnTime)} className={`${inputClass} mt-1 normal-case tracking-normal`}>
            {PAID_CHOICES.map((p) => <option key={p} value={p}>{paidName(p)}</option>)}
          </select>
        </label>
        <fieldset className="flex flex-col gap-1">
          <legend className="label-caps text-muted">{t('Form.again')}</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="radio" name="again" checked={wouldWorkAgain === true} onChange={() => setWouldWorkAgain(true)} />{t('common:yes')}</label>
            <label className="flex items-center gap-2"><input type="radio" name="again" checked={wouldWorkAgain === false} onChange={() => setWouldWorkAgain(false)} />{t('common:no')}</label>
          </div>
        </fieldset>
        <label className={fieldLabelClass}>{t('Form.body')}
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={5} maxLength={2000} className={`${inputClass} mt-1 normal-case tracking-normal`} />
        </label>
        <p className="-mt-2 text-xs text-muted">{t('Form.bodyHelp')}</p>
        <label className={fieldLabelClass}>{t('Form.year')}<input inputMode="numeric" value={year} maxLength={4} onChange={(e) => setYear(e.target.value.replace(/\D/g, ''))} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} className="mt-1" />
          <span>{t('Form.showName')}</span>
        </label>
        <ErrorList errors={errors} />
        {saved && <Notice tone="success">{t('Form.saved')}</Notice>}
        <Button type="submit" disabled={busy} className="self-start">{mine ? t('Form.saveChanges') : t('Form.post')}</Button>
      </form>
    </Card>
  );
}

function ListingEditor({ company, onDone }: { company: ReportCardCompany; onDone: () => void }) {
  const { viewer, refresh } = useReportCard();
  const [name, setName] = useState(company.name);
  const [kind, setKind] = useState<CompanyKind>(company.kind);
  const [website, setWebsite] = useState(company.website);
  const [hidden, setHidden] = useState(company.hidden);
  const [errors, setErrors] = useState<string[]>([]);
  const { t } = useT('reportCard');
  return (
    <Card className="mt-2 flex max-w-xl flex-col gap-3 p-5">
      <label className={fieldLabelClass}>{t('Listing.name')}<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
      <label className={fieldLabelClass}>{t('Listing.kind')}
        <select value={kind} onChange={(e) => setKind(e.target.value as CompanyKind)} className={`${inputClass} mt-1 normal-case tracking-normal`}>{COMPANY_KINDS.map((k) => <option key={k.id} value={k.id}>{kindName(k.id)}</option>)}</select>
      </label>
      <label className={fieldLabelClass}>{t('Listing.website')}<input type="url" value={website} onChange={(e) => setWebsite(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} className="mt-1" /><span>{t('Listing.hide')}</span></label>
      <ErrorList errors={errors} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={async () => {
          const r = await updateReportCardCompany(viewer, company.id, { name, kind, website, hidden });
          if (!r.ok) return setErrors(r.errors);
          void refresh(); onDone();
        }}>{t('Listing.save')}</Button>
        <Button type="button" variant="ghost" onClick={onDone}>{t('common:cancel')}</Button>
      </div>
    </Card>
  );
}
