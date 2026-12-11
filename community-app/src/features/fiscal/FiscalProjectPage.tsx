import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { FISCAL_IS_DEMO, fiscalProjectProblems, getFiscalProject, getFiscalSettings, startFiscalDonation, updateFiscalProject, type FiscalProject } from '@/core/fiscal';
import { useT } from '@/core/i18n';
import { Avatar, Button, ButtonLink, Card, EmptyState, ErrorList, fieldLabelClass, inputClass, MockBadge, Skeleton } from '@/design-system';
import { FiscalGate, money } from './FiscalParts';
import { useFiscal } from './useFiscal';

const AMOUNTS = [25, 50, 100, 250];

/** A sponsored project's page with its donate box (Joey, 2026-11-16). Donations stay closed until they're opened. */
export function FiscalProjectPage() {
  const { t } = useT('fiscal');
  const { slug = '' } = useParams();
  const { viewer, key, access, loading } = useFiscal();
  const project = useQuery({ queryKey: ['fiscal', 'project', slug, ...key], queryFn: () => getFiscalProject(viewer, slug), enabled: Boolean(access?.visible) });
  const settings = useQuery({ queryKey: ['fiscal', 'settings', ...key], queryFn: () => getFiscalSettings(viewer), enabled: Boolean(access?.visible) });
  const [editing, setEditing] = useState(false);
  if (loading || (access?.visible && project.isLoading)) return <Skeleton className="h-96" />;
  const p = project.data;
  return (
    <FiscalGate access={access}>
      {!p ? <EmptyState page title={t('FiscalProjectPage.unavailableTitle')} action={<ButtonLink to="/fiscal-sponsorship" variant="secondary">{t('FiscalProjectPage.allProjects')}</ButtonLink>}>{t('FiscalProjectPage.unavailableBody')}</EmptyState> : (
        <div className="flex flex-col gap-6">
          <p className="text-sm"><Link to="/fiscal-sponsorship" className="text-muted hover:text-tungsten">{t('FiscalPage.title')}</Link></p>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <article className="flex flex-col gap-4">
              <p className="label-caps text-tungsten">{t('FiscalProjectPage.sponsored')}</p>
              <h1 className="font-display text-4xl leading-tight sm:text-5xl">{p.title}</h1>
              <p className="text-lg text-text/90">{p.logline}</p>
              {p.owner && (
                <Link to={`/members/${p.owner.handle}`} className="flex items-center gap-3 self-start hover:text-tungsten">
                  <Avatar member={p.owner} size="sm" /><span className="font-medium">{p.owner.displayName}</span>
                </Link>
              )}
              {p.description && <p className="whitespace-pre-wrap text-text/85">{p.description}</p>}
              {!p.published && <p className="text-sm text-muted">{t('FiscalProjectPage.hidden')}</p>}
              {(access?.staff || p.owner?.id === viewer.member?.id) && !editing && <Button type="button" variant="secondary" className="self-start" onClick={() => setEditing(true)}>{t('FiscalProjectPage.edit')}</Button>}
              {editing && <ProjectEditor project={p} onDone={() => { setEditing(false); void project.refetch(); }} />}
            </article>
            <DonateBox project={p} open={Boolean(settings.data?.donationsOn)} />
          </div>
        </div>
      )}
    </FiscalGate>
  );
}

function DonateBox({ project, open }: { project: FiscalProject; open: boolean }) {
  const { t } = useT('fiscal');
  const { viewer } = useFiscal();
  const [amount, setAmount] = useState(50);
  const [note, setNote] = useState<string | null>(null);
  return (
    <Card as="section" aria-labelledby="donate-title" className="flex h-fit flex-col gap-4 p-5">
      <h2 id="donate-title" className="font-display text-2xl">{t('DonateBox.heading')}</h2>
      {project.goalUsd && <p className="text-sm text-muted">{t('DonateBox.goal', { amount: money(project.goalUsd) })}</p>}
      <div role="group" aria-label={t('DonateBox.amount')} className="grid grid-cols-[repeat(auto-fit,minmax(4.5rem,1fr))] gap-2">
        {AMOUNTS.map((a) => (
          <button key={a} type="button" aria-pressed={amount === a} onClick={() => setAmount(a)}
            className={`break-words rounded-lg border px-2 py-2 text-sm ${amount === a ? 'border-tungsten bg-tungsten-soft text-text' : 'border-line hover:border-tungsten'}`}>{money(a)}</button>
        ))}
      </div>
      <Button type="button" disabled={!open} onClick={async () => { const r = await startFiscalDonation(viewer, project.id, amount); setNote(r.ok ? null : r.errors[0] ?? null); }}>
        {t('DonateBox.donate', { amount: money(amount) })}
      </Button>
      {!open && <p className="text-sm text-muted">{t('DonateBox.closed')}</p>}
      {note && <p role="status" className="text-sm text-muted">{note}</p>}
      {FISCAL_IS_DEMO && <MockBadge>{t('DonateBox.demo')}</MockBadge>}
    </Card>
  );
}

function ProjectEditor({ project, onDone }: { project: FiscalProject; onDone: () => void }) {
  const { t } = useT('fiscal');
  const { viewer, refresh } = useFiscal();
  const [title, setTitle] = useState(project.title);
  const [logline, setLogline] = useState(project.logline);
  const [description, setDescription] = useState(project.description);
  const [goal, setGoal] = useState(project.goalUsd ? String(project.goalUsd) : '');
  const [published, setPublished] = useState(project.published);
  const [errors, setErrors] = useState<string[]>([]);
  const box = `${inputClass} mt-1 normal-case tracking-normal`;
  return (
    <Card className="flex flex-col gap-3 p-5">
      <label className={fieldLabelClass}>{t('ProjectEditor.title')}<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className={box} /></label>
      <label className={fieldLabelClass}>{t('ProjectEditor.logline')}<textarea value={logline} onChange={(e) => setLogline(e.target.value)} rows={2} maxLength={300} className={box} /></label>
      <label className={fieldLabelClass}>{t('FiscalApplyPage.about')}<textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={6} maxLength={4000} className={box} /></label>
      <label className={fieldLabelClass}>{t('ProjectEditor.goal')}<input type="number" min={1} step={1} value={goal} onChange={(e) => setGoal(e.target.value)} className={box} /></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} />{t('ProjectEditor.published')}</label>
      <ErrorList errors={errors} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={async () => {
          const edit = { title, logline, description, goalUsd: goal ? Math.round(Number(goal)) : null, published };
          const problems = fiscalProjectProblems(edit);
          if (problems.length) { setErrors(problems); return; }
          const r = await updateFiscalProject(viewer, project.id, edit);
          if (!r.ok) { setErrors(r.errors); return; }
          void refresh(); onDone();
        }}>{t('common:save')}</Button>
        <Button type="button" variant="secondary" onClick={onDone}>{t('common:cancel')}</Button>
      </div>
    </Card>
  );
}
