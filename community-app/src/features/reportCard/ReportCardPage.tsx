import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  addReportCardCompany, COMPANY_KINDS, getReportCardGuide, kindLabel, listReportCardCompanies, REPORT_CARD_IS_DEMO, saveReportCardGuide,
  type CompanyKind,
} from '@/core/reportCard';
import { Button, Card, EmptyState, ErrorList, fieldLabelClass, inputClass, MockBadge, Notice, PageHeader, Skeleton } from '@/design-system';
import { AdminDialog } from '../admin/AdminDialog';
import { GuideText, ReportCardGate, ScoreLine, Stars } from './ReportCardParts';
import { useReportCard } from './useReportCard';

/**
 * The distributor report card (Joey's build queue, 2026-11-16): the team's distribution guide beside members' ratings of
 * the distributors, festivals, sales agents and aggregators they've worked with.
 */
export function ReportCardPage() {
  const { viewer, key, access, loading } = useReportCard();
  const guide = useQuery({ queryKey: ['report-card', 'guide', ...key], queryFn: () => getReportCardGuide(viewer), enabled: Boolean(access?.visible) });
  const companies = useQuery({ queryKey: ['report-card', 'companies', ...key], queryFn: () => listReportCardCompanies(viewer), enabled: Boolean(access?.visible) });
  const [kind, setKind] = useState<CompanyKind | ''>('');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  if (loading) return <Skeleton className="h-96" />;
  const shown = (companies.data ?? []).filter((c) => (!kind || c.kind === kind) && (!q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <ReportCardGate access={access}>
      <p className="mb-2 text-sm"><Link to="/resources" className="text-muted hover:text-tungsten">Resource library</Link></p>
      <PageHeader eyebrow="Distribution" title="Distributor report card" actions={<div className="flex flex-wrap items-center gap-3">{REPORT_CARD_IS_DEMO && <MockBadge>Sample companies</MockBadge>}{access?.canReview && <Button type="button" onClick={() => setAdding(true)}>Add a company</Button>}</div>}>
        Members rate the distributors, festivals, sales agents and aggregators they’ve worked with. Only members can read it.
      </PageHeader>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-labelledby="rc-companies" className="flex flex-col gap-4">
          <h2 id="rc-companies" className="font-display text-2xl">Report card</h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Kind of company">
            {[{ id: '' as const, plural: 'All' }, ...COMPANY_KINDS].map((k) => (
              <button key={k.id || 'all'} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}
                className={`rounded-full border px-3 py-1 text-sm ${kind === k.id ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-tungsten'}`}>{k.plural}</button>
            ))}
          </div>
          <label><span className="sr-only">Search companies</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies" className={inputClass} /></label>
          {companies.isLoading ? <Skeleton className="h-40" /> : shown.length === 0 ? (
            <EmptyState level="h2" title={q || kind ? 'No companies match' : 'No companies yet'}>{access?.canReview ? 'Add a company you’ve worked with and write the first review.' : 'Check back soon.'}</EmptyState>
          ) : (
            <ul className="flex flex-col gap-3">
              {shown.map((c) => (
                <li key={c.id}>
                  <Card className="flex flex-col gap-1 p-4 sm:p-5">
                    <p className="label-caps text-muted">{kindLabel(c.kind)}{c.hidden ? ' · Hidden' : ''}</p>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="font-display text-xl"><Link to={`/resources/report-card/${c.slug}`} className="hover:text-tungsten">{c.name}</Link></h3>
                      <Stars value={c.avgStars} />
                    </div>
                    <ScoreLine company={c} />
                    {c.myReview && <p className="text-xs text-tungsten">You reviewed this</p>}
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
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(body);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 id="rc-guide" className="font-display text-2xl">Distribution guide</h2>
      {loading ? <Skeleton className="h-40" /> : editing ? (
        <>
          <label className={fieldLabelClass}>Guide text
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={16} maxLength={20000} className={`${inputClass} mt-1 font-mono text-xs normal-case tracking-normal`} />
          </label>
          <p className="text-xs text-muted">Start a line with “## ” for a heading and “- ” for a list item. Leave a blank line between sections.</p>
          <ErrorList errors={errors} />
          <div className="flex gap-2">
            <Button type="button" onClick={async () => {
              const r = await saveReportCardGuide(viewer, draft);
              if (!r.ok) return setErrors(r.errors);
              setErrors([]); setEditing(false); setSaved(true); void refresh();
            }}>Save guide</Button>
            <Button type="button" variant="ghost" onClick={() => { setEditing(false); setErrors([]); }}>Cancel</Button>
          </div>
        </>
      ) : (
        <>
          {body ? <GuideText body={body} /> : <p className="text-sm text-muted">The team hasn’t written the guide yet.</p>}
          {saved && <Notice tone="success">Guide saved.</Notice>}
          {canEdit && <Button type="button" variant="secondary" className="self-start" onClick={() => { setDraft(body); setSaved(false); setEditing(true); }}>Edit guide</Button>}
        </>
      )}
    </Card>
  );
}

function AddCompanyDialog({ onClose }: { onClose: () => void }) {
  const { viewer, refresh } = useReportCard();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CompanyKind>('distributor');
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <AdminDialog title="Add a company" description="Add a distributor, festival, sales agent or aggregator you’ve worked with, then write your review. If it’s already listed, you’ll go straight to it." onClose={onClose}>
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
        <label className={fieldLabelClass}>Company name<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <label className={fieldLabelClass}>Kind
          <select value={kind} onChange={(e) => setKind(e.target.value as CompanyKind)} className={`${inputClass} mt-1 normal-case tracking-normal`}>{COMPANY_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
        </label>
        <label className={fieldLabelClass}>Website (optional)<input type="url" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://" className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>Add company</Button></div>
      </form>
    </AdminDialog>
  );
}
