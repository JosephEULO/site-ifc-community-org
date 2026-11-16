import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  decideFiscalApplication, getFiscalSettings, listFiscalProjects, myFiscalApplications, reviewFiscalApplications, saveFiscalSettings, usd, withdrawFiscalApplication,
  type FiscalApplication, type FiscalSettings,
} from '@/core/fiscal';
import { Button, ButtonLink, Card, EmptyState, ErrorList, fieldLabelClass, inputClass, Notice, PageHeader, Skeleton } from '@/design-system';
import { timeAgo } from '@/core/format';
import { FiscalGate, STATUS_LABEL } from './FiscalParts';
import { useFiscal } from './useFiscal';

/**
 * Fiscal Sponsorship (Joey, 2026-11-16): sponsored projects, the member's own applications, and for staff the review
 * queue. The Super Admin also edits the wording and the fee terms here.
 */
export function FiscalPage() {
  const { viewer, key, access, loading } = useFiscal();
  const settings = useQuery({ queryKey: ['fiscal', 'settings', ...key], queryFn: () => getFiscalSettings(viewer), enabled: Boolean(access?.visible) });
  const projects = useQuery({ queryKey: ['fiscal', 'projects', ...key], queryFn: () => listFiscalProjects(viewer), enabled: Boolean(access?.visible) });
  const mine = useQuery({ queryKey: ['fiscal', 'mine', ...key], queryFn: () => myFiscalApplications(viewer), enabled: Boolean(access?.visible && viewer.member) });
  if (loading) return <Skeleton className="h-96" />;
  return (
    <FiscalGate access={access}>
      <PageHeader eyebrow="The Collective" title="Fiscal Sponsorship" actions={access?.canApply ? <ButtonLink to="/fiscal-sponsorship/apply">Apply for sponsorship</ButtonLink> : undefined}>
        {settings.data?.intro}
      </PageHeader>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="fiscal-projects" className="flex flex-col gap-4">
          <h2 id="fiscal-projects" className="font-display text-2xl">Sponsored projects</h2>
          {projects.isLoading ? <Skeleton className="h-40" /> : projects.data?.length ? (
            <ul className="grid gap-4 sm:grid-cols-2">
              {projects.data.map((p) => (
                <li key={p.id}>
                  <Card className="flex h-full flex-col gap-2 p-5">
                    <h3 className="font-display text-xl"><Link to={`/fiscal-sponsorship/${p.slug}`} className="hover:text-tungsten">{p.title}</Link></h3>
                    <p className="text-sm text-text/85">{p.logline}</p>
                    <p className="mt-auto text-xs text-muted">{p.owner?.displayName ?? 'A member'}{p.goalUsd ? ` · Goal ${usd(p.goalUsd)}` : ''}{p.published ? '' : ' · Hidden'}</p>
                  </Card>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No sponsored projects yet">Approved projects show up here with their own page.</EmptyState>}
        </section>
        <aside className="flex flex-col gap-6">
          {viewer.member && <MyApplications apps={mine.data ?? []} />}
          {settings.data && <FeeTerms settings={settings.data} />}
        </aside>
      </div>
      {access?.staff && <ReviewQueue />}
      {access?.superAdmin && settings.data && <SettingsEditor settings={settings.data} />}
    </FiscalGate>
  );
}

function FeeTerms({ settings }: { settings: FiscalSettings }) {
  return (
    <Card className="flex flex-col gap-2 p-5">
      <h2 className="font-display text-xl">Fee terms</h2>
      <p className="whitespace-pre-wrap text-sm text-text/85">{settings.feeTerms}</p>
    </Card>
  );
}

function MyApplications({ apps }: { apps: FiscalApplication[] }) {
  const { viewer, refresh } = useFiscal();
  const [error, setError] = useState<string | null>(null);
  return (
    <Card as="section" aria-labelledby="fiscal-mine" className="flex flex-col gap-3 p-5">
      <h2 id="fiscal-mine" className="font-display text-xl">My applications</h2>
      {apps.length === 0 ? <p className="text-sm text-muted">You haven’t applied yet.</p> : (
        <ul className="flex flex-col gap-3">
          {apps.map((a) => (
            <li key={a.id} className="border-t border-line pt-3 text-sm first:border-0 first:pt-0">
              <p className="font-medium">{a.projectTitle}</p>
              <p className="text-xs text-muted">{STATUS_LABEL[a.status]} · applied {timeAgo(a.createdAt)}</p>
              {a.decisionNote && <p className="mt-1 text-text/85">“{a.decisionNote}”</p>}
              {a.projectSlug && <Link to={`/fiscal-sponsorship/${a.projectSlug}`} className="mt-1 inline-block text-xs text-tungsten hover:underline">See the project page</Link>}
              {a.status === 'submitted' && (
                <button type="button" className="mt-1 block text-xs text-muted hover:text-tungsten" onClick={async () => {
                  const r = await withdrawFiscalApplication(viewer, a.id);
                  setError(r.ok ? null : r.errors[0] ?? null);
                  void refresh();
                }}>Withdraw<span className="sr-only"> {a.projectTitle}</span></button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </Card>
  );
}

function ReviewQueue() {
  const { viewer, key, refresh } = useFiscal();
  const apps = useQuery({ queryKey: ['fiscal', 'review', ...key], queryFn: () => reviewFiscalApplications(viewer) });
  const waiting = (apps.data ?? []).filter((a) => a.status === 'submitted');
  const done = (apps.data ?? []).filter((a) => a.status !== 'submitted');
  return (
    <section aria-labelledby="fiscal-review" className="mt-10 flex flex-col gap-4">
      <h2 id="fiscal-review" className="font-display text-2xl">Applications to review <span className="text-base text-muted">({waiting.length} waiting)</span></h2>
      {waiting.length === 0 && <p className="text-sm text-muted">Nothing waiting.</p>}
      <ul className="flex flex-col gap-4">{waiting.map((a) => <li key={a.id}><ReviewCard app={a} onDone={() => void refresh()} viewerKey={viewer} /></li>)}</ul>
      {done.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted hover:text-tungsten">Decided ({done.length})</summary>
          <ul className="mt-2 flex flex-col gap-1">{done.map((a) => <li key={a.id}>{a.projectTitle} · {a.applicant?.displayName ?? 'A member'} · {STATUS_LABEL[a.status]}</li>)}</ul>
        </details>
      )}
    </section>
  );
}

function ReviewCard({ app, onDone, viewerKey }: { app: FiscalApplication; onDone: () => void; viewerKey: Parameters<typeof decideFiscalApplication>[0] }) {
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const decide = async (decision: 'approved' | 'declined') => {
    setBusy(true);
    const r = await decideFiscalApplication(viewerKey, app.id, decision, note);
    setBusy(false);
    if (!r.ok) setErrors(r.errors); else onDone();
  };
  return (
    <Card as="article" className="flex flex-col gap-2 p-5">
      <h3 className="font-display text-xl">{app.projectTitle}</h3>
      <p className="text-xs text-muted">{app.applicant?.displayName ?? 'A member'} · applied {timeAgo(app.createdAt)} · budget {usd(app.budgetUsd)}</p>
      <p className="text-sm">{app.logline}</p>
      {app.description && <p className="whitespace-pre-wrap text-sm text-text/85">{app.description}</p>}
      {app.timeline && <p className="text-sm text-text/85"><span className="text-muted">Timeline:</span> {app.timeline}</p>}
      <p className="text-xs text-muted">Confirmed: holds the copyright, charitable use of funds, accepts the fee terms.</p>
      <label className={`${fieldLabelClass} mt-2`}>Note to the applicant (optional)
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} className={`${inputClass} mt-1 normal-case tracking-normal`} />
      </label>
      <ErrorList errors={errors} />
      <div className="flex gap-2">
        <Button type="button" disabled={busy} onClick={() => void decide('approved')}>Approve<span className="sr-only"> {app.projectTitle}</span></Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => void decide('declined')}>Decline<span className="sr-only"> {app.projectTitle}</span></Button>
      </div>
    </Card>
  );
}

function SettingsEditor({ settings }: { settings: FiscalSettings }) {
  const { viewer, refresh } = useFiscal();
  const [intro, setIntro] = useState(settings.intro);
  const [feeTerms, setFeeTerms] = useState(settings.feeTerms);
  const [donationsOn, setDonationsOn] = useState(settings.donationsOn);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  return (
    <Card as="section" aria-labelledby="fiscal-settings" className="mt-10 flex flex-col gap-3 p-5">
      <h2 id="fiscal-settings" className="font-display text-2xl">Settings <span className="text-base text-muted">(Super Admin)</span></h2>
      <label className={fieldLabelClass}>Introduction<textarea value={intro} onChange={(e) => setIntro(e.target.value)} rows={3} maxLength={2000} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
      <label className={fieldLabelClass}>Fee terms (applicants accept these)<textarea value={feeTerms} onChange={(e) => setFeeTerms(e.target.value)} rows={4} maxLength={4000} className={`${inputClass} mt-1 normal-case tracking-normal`} /></label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={donationsOn} onChange={(e) => setDonationsOn(e.target.checked)} className="mt-1" />
        <span>Open donations. Only once the nonprofit status is approved and payments are set up; until payments are connected, the donate button still won’t charge anyone.</span>
      </label>
      <ErrorList errors={errors} />
      {saved && <Notice tone="success">Saved.</Notice>}
      <Button type="button" className="self-start" onClick={async () => {
        const r = await saveFiscalSettings(viewer, { intro, feeTerms, donationsOn });
        setErrors(r.ok ? [] : r.errors); setSaved(r.ok); void refresh();
      }}>Save settings</Button>
    </Card>
  );
}
