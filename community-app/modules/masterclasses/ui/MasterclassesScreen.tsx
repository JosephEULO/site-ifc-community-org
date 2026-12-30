import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ButtonLink, Card, EmptyState, PageHeader, Skeleton, canModerate, fmtDateTime, isSignedIn, moduleNamespace, useT, useViewer } from '@/core/public';
import { listMasterclasses, type Masterclass } from '../client/api';

type Lists = { upcoming: Masterclass[]; past: Masterclass[] };

/**
 * Level-Up › Masterclasses: upcoming sessions (sign up on the event) and past recordings. The list is for members, so a
 * signed-out visitor gets the site's usual guest page (Request an invite, Sign in) and the list is never asked for.
 */
export default function MasterclassesScreen({ load = listMasterclasses }: { load?: typeof listMasterclasses }) {
  const { t } = useT(moduleNamespace('masterclasses'));
  const { viewer } = useViewer();
  const member = isSignedIn(viewer);
  const [data, setData] = useState<Lists | null | undefined>(undefined);
  useEffect(() => {
    if (!member) return;
    let live = true;
    load().then((r) => { if (live) setData(r.ok ? r.value : null); }, () => { if (live) setData(null); });
    return () => { live = false; };
  }, [load, member]);
  if (!member) {
    return (
      <EmptyState
        page
        title={t('guest.title')}
        action={
          <div className="flex flex-wrap gap-3">
            <ButtonLink to="/join">{t('guest.request')}</ButtonLink>
            <ButtonLink to="/sign-in" variant="secondary">{t('guest.signIn')}</ButtonLink>
          </div>
        }
      >
        {t('guest.body')}
      </EmptyState>
    );
  }
  const actions = canModerate(viewer) ? <ButtonLink to="/learn/masterclasses/manage" variant="secondary">{t('list.manage')}</ButtonLink> : undefined;

  const card = (m: Masterclass) => (
    <Card as="li" key={m.eventId} className="flex flex-col gap-2 p-5">
      <p className="label-caps text-xs text-tungsten">
        {t('list.badge')}{m.plusOnly ? ` · ${t('list.plus')}` : ''}
      </p>
      <h3 className="font-display text-2xl">{m.title}</h3>
      <p className="text-sm text-muted">{fmtDateTime(m.startsAt)}{m.online ? ` · ${t('list.online')}` : m.location ? ` · ${m.location}` : ''}</p>
      {m.instructor.name && (
        <p className="text-sm">
          {t('list.with')}{' '}
          {m.instructor.handle ? <Link to={`/members/${m.instructor.handle}`} className="underline">{m.instructor.name}</Link> : m.instructor.name}
        </p>
      )}
      {m.summary && <p className="text-sm text-muted">{m.summary}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {!m.ended && <ButtonLink to={`/events/${m.eventId}`}>{t('list.signUp')}</ButtonLink>}
        {m.recording && <a href={m.recording} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm underline" data-testid="recording">{t('list.watch')}</a>}
        {m.recordingLocked && <p className="text-sm text-tungsten" data-testid="locked">{t('list.locked')}</p>}
        {m.ended && !m.recording && !m.recordingLocked && <p className="text-sm text-muted">{t('list.noRecording')}</p>}
      </div>
    </Card>
  );

  return (
    <>
      <PageHeader eyebrow={t('list.eyebrow')} title={t('list.title')} actions={actions}>{t('list.intro')}</PageHeader>
      {data === undefined && <Skeleton className="h-40" />}
      {data === null && <p role="alert">{t('list.failed')}</p>}
      {data && (
        <>
          <h2 className="mb-3 font-display text-3xl">{t('list.upcoming')}</h2>
          {data.upcoming.length ? <ul className="mb-10 grid gap-4 sm:grid-cols-2">{data.upcoming.map(card)}</ul> : <div className="mb-10"><EmptyState title={t('list.noneUpcoming')} /></div>}
          <h2 className="mb-3 font-display text-3xl">{t('list.past')}</h2>
          {data.past.length ? <ul className="grid gap-4 sm:grid-cols-2">{data.past.map(card)}</ul> : <EmptyState title={t('list.nonePast')} />}
        </>
      )}
    </>
  );
}
