import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  addReportCardCompany, COMPANY_KINDS, getReportCardGuide, listReportCardCompanies, REPORT_CARD_IS_DEMO, saveReportCardGuide,
  type CompanyKind,
} from '@/core/reportCard';
import { useT } from '@/core/i18n';
import { Button, Card, EmptyState, ErrorList, fieldLabelClass, inputClass, MockBadge, Notice, PageHeader, Skeleton } from '@/design-system';
import { AdminDialog } from '../admin/AdminDialog';
import { GuideText, kindName, kindPlural, ReportCardGate, ScoreLine, Stars } from './ReportCardParts';
import { useReportCard } from './useReportCard';

/**
 * The distributor report card (Joey's build queue, 2026-11-16): the team's distribution guide beside members' ratings of
 * the distributors, festivals, sales agents and aggregators they've worked with.
 */
export function ReportCardPage() {
  const { viewer, key, access, loading } = useReportCard();
  const { t } = useT('reportCard');
  const guide = useQuery({ queryKey: ['report-card', 'guide', ...key], queryFn: () => getReportCardGuide(viewer), enabled: Boolean(access?.visible) });
  const companies = useQuery({ queryKey: ['report-card', 'companies', ...key], queryFn: () => listReportCardCompanies(viewer), enabled: Boolean(access?.visible) });
  const [kind, setKind] = useState<CompanyKind | ''>('');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  if (loading) return <Skeleton className="h-96" />;
  const shown = (companies.data ?? []).filter((c) => (!kind || c.kind === kind) && (!q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <ReportCardGate access={access}>
      <p className="mb-2 text-sm"><Link to="/resources" className="text-muted hover:text-tungsten">{t('Gate.library')}</Link></p>
      <PageHeader eyebrow={t('Teaser.eyebrow')} title={t('Page.title')} actions={<div className="flex flex-wrap items-center gap-3">{REPORT_CARD_IS_DEMO && <MockBadge>{t('Page.demo')}</MockBadge>}{access?.canReview && <Button type="button" onClick={() => setAdding(true)}>{t('Page.add')}</Button>}</div>}>
        {t('Page.intro')}
      </PageHeader>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-labelledby="rc-companies" className="flex flex-col gap-4">
          <h2 id="rc-companies" className="font-display text-2xl">{t('Page.listHeading')}</h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('Page.kindGroup')}>
            {[{ id: '' as const, plural: t('common:all') }, ...COMPANY_KINDS.map((x) => ({ id: x.id, plural: kindPlural(x.id) }))].map((k) => (
              <button key={k.id || 'all'} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}
                className={`rounded-full border px-3 py-1 text-sm ${kind === k.id ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-tungsten'}`}>{k.plural}</button>
            ))}
          </div>
          <label><span className="sr-only">{t('Page.search')}</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Page.search')} className={inputClass} /></label>
          {companies.isLoading ? <Skeleton className="h-40" /> : shown.length === 0 ? (
            <EmptyState level="h2" title={q || kind ? t('Page.noMatch') : t('Page.none')}>{access?.canReview ? t('Page.noneReviewer') : t('Page.checkBack')}</EmptyState>
          ) : (
            <ul className="flex flex-col gap-3">
              {shown.map((c) => (
                <li key={c.id}>
                  <Card className="flex flex-col gap-1 p-4 sm:p-5">
                    <p className="label-caps text-muted">{c.hidden ? t('Page.kindHidden', { kind: kindName(c.kind) }) : kindName(c.kind)}</p>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="font-display text-xl"><Link to={`/resources/report-card/${c.slug}`} className="hover:text-tungsten">{c.name}</Link></h3>
                      <Stars value={c.avgStars} />
                    </div>
                    <ScoreLine company={c} />
                    {c.myReview && <p className="text-xs text-tungsten">{t('Page.reviewed')}</p>}
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </section>
        <aside aria-labelledby="rc-guide">
          <GuideCard body={guide.data ?? ''} loading={guide.isLoading} canEdit={Boolean(access?.staff)} />
        </aside>
      </div>
      {adding && <AddCompanyDialog onClose={() => setAdding(false)} />}
    </ReportCardGate>
  );
}

function GuideCard({ body, loading, canEdit }: { body: string; loading: boolean; canEdit: boolean }) {
  const { viewer, refresh } = useReportCard();
  const { t } = useT('reportCard');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(body);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 id="rc-guide" className="font-display text-2xl">{t('Guide.title')}</h2>
      {loading ? <Skeleton className="h-40" /> : editing ? (
        <>
          <label className={fieldLabelClass}>{t('Guide.text')}
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={16} maxLength={20000} className={`${inputClass} mt-1 font-mono text-xs normal-case tracking-normal`} />
          </label>
          <p className="text-xs text-muted">{t('Guide.help')}</p>
          <ErrorList errors={errors} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={async () => {
              const r = await saveReportCardGuide(viewer, draft);
              if (!r.ok) return setErrors(r.errors);
              setErrors([]); setEditing(false); setSaved(true); void refresh();
            }}>{t('Guide.save')}</Button>
            <Button type="button" variant="ghost" onClick={() => { setEditing(false); setErrors([]); }}>{t('common:cancel')}</Button>
          </div>
        </>
      ) : (
        <>
          {body ? <GuideText body={body} /> : <p className="text-sm text-muted">{t('Guide.empty')}</p>}
          {saved && <Notice tone="success">{t('Guide.saved')}</Notice>}
          {canEdit && <Button type="button" variant="secondary" className="self-start" onClick={() => { setDraft(body); setSaved(false); setEditing(true); }}>{t('Guide.edit')}</Button>}
        </>
      )}
    </Card>
  );
}

function AddCompanyDialog({ onClose }: { onClose: () => void }) {
  const { viewer, refresh } = useReportCard();
  const navigate = useNavigate();
  const { t } = useT('reportCard');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CompanyKind>('distributor');
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <AdminDialog title={t('Page.add')} description={t('AddCompany.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const r = await addReportCardCompany(viewer, { name, kind, website });
        setBusy(false);
        if (!r.ok) return setErrors(r.errors);
        void refresh();
        onClose();
        void navigate(`/resources/report-card/${r.value}#write`);
      }}>
        <ErrorList errors={errors} />
        <label className={fieldLabelClass}>{t('Listing.name')}<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className={fieldLabelClass}>{t('Listing.kind')}
          <select value={kind} onChange={(e) => setKind(e.target.value as CompanyKind)} className={`${inputClass} mt-1 normal-case tracking-normal`}>{COMPANY_KINDS.map((k) => <option key={k.id} value={k.id}>{kindName(k.id)}</option>)}</select>
        </label>
        <label className={fieldLabelClass}>{t('AddCompany.website')}<input type="url" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder={/* i18n-ignore */ 'https://'} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={busy}>{t('AddCompany.submit')}</Button></div>
      </form>
    </AdminDialog>
  );
}
