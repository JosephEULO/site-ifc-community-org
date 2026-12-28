/**
 * Admin, Crews (Joey, Dec 2, 2026: "With my approval"): the Super Admin approves or declines each crew members ask to
 * start (with a note), and archives or brings back approved crews. Approving makes the crew's private group and sends
 * the invites made when it was asked for. Nothing is deleted.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { CREW_LIMITS, decideCrew, listCrews, type CrewCard, type CrewDecision } from '@/core/crews';
import { useMembersById } from '@/core/members/useMembersById';
import { fmtDate, useT } from '@/core/i18n';
import { Button, Card, ErrorList } from '@/design-system';
import { inputClass } from '@/features/admin/AdminDialog';
import { crewPlace, useCrewsKey, useCrewsRefresh } from './CrewParts';

function Waiting({ crew, askedBy }: { crew: CrewCard; askedBy: string }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const refresh = useCrewsRefresh();
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const decide = async (d: CrewDecision) => {
    setBusy(true);
    const r = await decideCrew(viewer, crew.id, d, note);
    setBusy(false);
    setErrors(r.ok ? [] : r.errors);
    if (r.ok) refresh();
  };
  return (
    <li className="flex flex-col gap-2 py-4">
      <div className="min-w-0">
        <Link to={`/crews/${crew.slug}`} className="font-display text-xl break-words hover:underline">{crew.name}</Link>
        <p className="text-sm text-muted break-words">{[crewPlace(t, crew), t(`workMode.${crew.workMode}`), t('admin.askedBy', { name: askedBy, date: fmtDate(crew.createdAt) })].join(' · ')}</p>
        {crew.tagline && <p className="text-sm break-words">{crew.tagline}</p>}
        {crew.openRoles.length > 0 && <p className="text-xs text-muted break-words">{t('admin.openRoles', { roles: crew.openRoles.map((r) => t(`roles.${r}`)).join(', ') })}</p>}
      </div>
      <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('admin.note')}
        <input className={inputClass} value={note} maxLength={CREW_LIMITS.note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="px-3 py-2" disabled={busy} aria-label={t('admin.approveLabel', { name: crew.name })} onClick={() => void decide('approved')}>{t('admin.approve')}</Button>
        <Button type="button" variant="secondary" className="px-3 py-2" disabled={busy} aria-label={t('admin.declineLabel', { name: crew.name })} onClick={() => void decide('declined')}>{t('admin.decline')}</Button>
      </div>
      {errors.length > 0 && <ErrorList errors={errors} />}
    </li>
  );
}

function Shelf({ crew, decision }: { crew: CrewCard; decision: 'archived' | 'restored' }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const refresh = useCrewsRefresh();
  const [errors, setErrors] = useState<string[]>([]);
  return (
    <li className="flex flex-wrap items-center gap-2 py-3">
      <Link to={`/crews/${crew.slug}`} className="min-w-0 flex-1 break-words font-medium hover:underline">{crew.name}</Link>
      <span className="text-xs text-muted">{crewPlace(t, crew)}</span>
      <Button type="button" variant="ghost" className="px-2 py-1 text-xs" aria-label={t(decision === 'archived' ? 'admin.archiveLabel' : 'admin.restoreLabel', { name: crew.name })}
        onClick={async () => { const r = await decideCrew(viewer, crew.id, decision); setErrors(r.ok ? [] : r.errors); if (r.ok) refresh(); }}>
        {decision === 'archived' ? t('admin.archive') : t('admin.restore')}
      </Button>
      {errors.length > 0 && <ErrorList errors={errors} className="w-full" />}
    </li>
  );
}

export function CrewApprovalsPanel() {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const key = useCrewsKey();
  const { data: pending = [] } = useQuery({ queryKey: ['crews', 'admin', 'pending', ...key], queryFn: () => listCrews(viewer, 'pending') });
  const { data: approved = [] } = useQuery({ queryKey: ['crews', 'admin', 'all', ...key], queryFn: () => listCrews(viewer, 'all') });
  const { data: archived = [] } = useQuery({ queryKey: ['crews', 'admin', 'archived', ...key], queryFn: () => listCrews(viewer, 'archived') });
  const askers = useMembersById(pending.map((c) => c.createdBy));
  const live = approved.filter((c) => c.status === 'approved');
  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-3xl text-sm text-muted">{t('admin.intro')}</p>
      <Card as="section" aria-labelledby="crews-to-approve" className="p-5">
        <h2 id="crews-to-approve" className="font-display text-2xl">{t('admin.toApprove')}</h2>
        {pending.length === 0 ? <p className="mt-2 text-sm text-muted">{t('admin.noneWaiting')}</p> : (
          <ul className="flex flex-col divide-y divide-line">
            {pending.map((c) => <Waiting key={c.id} crew={c} askedBy={(c.createdBy && askers.get(c.createdBy)?.displayName) || t('someone')} />)}
          </ul>
        )}
      </Card>
      <Card as="section" aria-labelledby="crews-approved" className="p-5">
        <h2 id="crews-approved" className="font-display text-2xl">{t('admin.approved')}</h2>
        {live.length === 0 ? <p className="mt-2 text-sm text-muted">{t('admin.noneApproved')}</p> : <ul className="flex flex-col divide-y divide-line">{live.map((c) => <Shelf key={c.id} crew={c} decision="archived" />)}</ul>}
      </Card>
      {archived.length > 0 && (
        <Card as="section" aria-labelledby="crews-archived" className="p-5">
          <h2 id="crews-archived" className="font-display text-2xl">{t('admin.archived')}</h2>
          <ul className="flex flex-col divide-y divide-line">{archived.map((c) => <Shelf key={c.id} crew={c} decision="restored" />)}</ul>
        </Card>
      )}
    </div>
  );
}
