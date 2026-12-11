import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { listSpaceRequests, reviewSpaceRequest, type SpaceRequest } from '@/core/spacesDir';
import { Button, Card, Pill } from '@/design-system';
import { inputClass } from './AdminDialog';
import { fmtDate, useT } from '@/core/i18n';

const dateText = (iso: string) => fmtDate(iso, { day: 'numeric', month: 'short' });

/** Members' Space requests (Joey's mockup 07): the Super Admin approves (the Space is made with them as moderator) or declines with a note. */
export function SpaceRequestsSection() {
  const { t } = useT('admin');
  const { viewer, account } = useViewer();
  const { data = [] } = useQuery({ queryKey: ['space-requests', account.id], queryFn: () => listSpaceRequests(viewer) });
  const waiting = data.filter((r) => r.status === 'pending');
  const answered = data.filter((r) => r.status !== 'pending').slice(0, 5);
  return (
    <section aria-labelledby="space-requests-h" className="flex flex-col gap-3">
      <h3 id="space-requests-h" className="font-display text-2xl">{t('SpaceRequests.title')} {waiting.length > 0 && <span className="text-tungsten">({waiting.length})</span>}</h3>
      {waiting.length === 0 && <p className="text-sm text-muted">{t('SpaceRequests.none')}</p>}
      <ul className="grid gap-3 lg:grid-cols-2">
        {waiting.map((r) => <li key={r.id}><RequestCard request={r} /></li>)}
      </ul>
      {answered.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">{t('SpaceRequests.recent')}</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {answered.map((r) => (
              <li key={r.id}>
                {r.name} · {r.status === 'approved' ? t('SpaceRequests.approved') : t('SpaceRequests.declined')}{r.requestedBy ? ` · ${t('SpaceRequests.askedBy', { name: r.requestedBy.displayName })}` : ''}
                {r.spaceSlug && <> · <Link to={`/spaces/${r.spaceSlug}`} className="text-tungsten hover:underline">{t('common:open')}</Link></>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function RequestCard({ request: r }: { request: SpaceRequest }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const answer = async (approve: boolean) => {
    setBusy(true);
    const res = await reviewSpaceRequest(viewer, r.id, approve, note);
    setBusy(false);
    if (!res.ok) return setErrors(res.errors);
    await queryClient.invalidateQueries({ queryKey: ['space-requests'] });
    await queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
  };
  return (
    <Card className="flex h-full flex-col gap-2 p-5">
      <div className="flex items-start justify-between gap-3">
        <h4 className="font-display text-xl leading-tight">{r.name}</h4>
        <Pill tone="neutral">{t(`visibility.${r.visibility}`)}</Pill>
      </div>
      <p className="text-sm text-text/85">{r.tagline}</p>
      <p className="text-sm text-muted">{r.description}</p>
      {r.topics.length > 0 && <p className="text-xs text-muted">{t('SpaceRequests.topics', { topics: r.topics.join(', ') })}</p>}
      {r.reason && <p className="text-sm">{t('SpaceRequests.why', { reason: r.reason })}</p>}
      <p className="text-xs text-muted">{t('SpaceRequests.askedOn', { name: r.requestedBy?.displayName ?? t('SpaceRequests.aMember'), date: dateText(r.createdAt) })}</p>
      <label className="mt-1 flex flex-col gap-1 text-xs text-muted">
        {t('SpaceRequests.note')}
        <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className={inputClass} aria-label={t('SpaceRequests.noteLabel', { name: r.name })} />
      </label>
      {errors.length > 0 && <ul role="alert" className="text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        <Button type="button" disabled={busy} className="px-4 py-2" onClick={() => answer(true)} aria-label={t('SpaceRequests.approveLabel', { name: r.name })}>{t('SpaceRequests.approve')}</Button>
        <Button type="button" variant="secondary" disabled={busy} className="px-4 py-2" onClick={() => answer(false)} aria-label={t('SpaceRequests.declineLabel', { name: r.name })}>{t('SpaceRequests.decline')}</Button>
      </div>
    </Card>
  );
}
