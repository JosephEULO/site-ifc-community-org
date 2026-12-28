/**
 * Independent Crews (Joey, Dec 2, 2026): the directory. Crew cards with filters by name, home base (typed, matched as
 * text), Remote (crews that work remotely or want a role filled from anywhere) and My crews, the invites waiting for you,
 * and Start a crew. Members only; the Super Admin also sees it while the switch is off.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { answerCrewRequest, listCrews, myCrewInvites, type CrewCard, type CrewInvite } from '@/core/crews';
import { useT } from '@/core/i18n';
import { Button, ButtonLink, Card, EmptyState, ErrorList, PageHeader, Skeleton, inputClass } from '@/design-system';
import { CrewCardView, CrewsOffNote, canSeeCrews, crewPlace, useCrewsKey, useCrewsRefresh } from './CrewParts';

const fold = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

function Invites() {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const key = useCrewsKey();
  const refresh = useCrewsRefresh();
  const [errors, setErrors] = useState<string[]>([]);
  const { data = [] } = useQuery({ queryKey: ['crews', 'invites', ...key], queryFn: () => myCrewInvites(viewer) });
  if (!data.length) return null;
  const answer = async (i: CrewInvite, decision: 'accepted' | 'declined') => {
    const r = await answerCrewRequest(viewer, i.id, decision);
    setErrors(r.ok ? [] : r.errors);
    if (r.ok) refresh();
  };
  return (
    <Card as="section" aria-labelledby="crew-invites" className="mb-6 flex flex-col gap-3 p-5">
      <h2 id="crew-invites" className="font-display text-2xl">{t('invites.title')}</h2>
      <ul className="flex flex-col gap-3">
        {data.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1 text-sm break-words">
              {t('invites.line', { crew: i.crew.name, role: t(`roles.${i.crewRole}`) })}
              {i.standing !== 'member' && <span className="text-muted"> · {t(`standing.${i.standing}`)}{i.guestFor ? ` (${i.guestFor})` : ''}</span>}
              {' '}<Link to={`/crews/${i.crew.slug}`} className="text-tungsten hover:underline">{t('open')}</Link>
            </p>
            <Button type="button" className="px-3 py-2" onClick={() => void answer(i, 'accepted')} aria-label={t('invites.acceptLabel', { crew: i.crew.name })}>{t('invites.accept')}</Button>
            <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => void answer(i, 'declined')} aria-label={t('invites.declineLabel', { crew: i.crew.name })}>{t('invites.decline')}</Button>
          </li>
        ))}
      </ul>
      {errors.length > 0 && <ErrorList errors={errors} />}
    </Card>
  );
}

export function CrewsPage() {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const key = useCrewsKey();
  const [name, setName] = useState('');
  const [place, setPlace] = useState('');
  const [remote, setRemote] = useState(false);
  const [mine, setMine] = useState(false);
  const list = mine ? 'mine' : remote ? 'remote' : 'all';
  const { data, isLoading } = useQuery({ queryKey: ['crews', 'list', list, ...key], queryFn: () => listCrews(viewer, list), enabled: canSeeCrews(viewer) });
  if (!viewer.member) return <EmptyState page title={t('signIn')} action={<ButtonLink to="/sign-in">{t('signInButton')}</ButtonLink>}>{t('signInBody')}</EmptyState>;
  if (!canSeeCrews(viewer)) return <EmptyState page title={t('unavailable')}>{t('unavailableBody')}</EmptyState>;

  const shown = (data ?? []).filter((c: CrewCard) => (!name.trim() || fold(c.name).includes(fold(name.trim())))
    && (!place.trim() || fold(crewPlace(t, c)).includes(fold(place.trim())))
    && (!(mine && remote) || c.workMode !== 'in_person' || c.remoteRoles.length > 0));
  const toggle = 'label-caps inline-flex items-center rounded-lg border px-3 py-2 text-xs transition';

  return (
    <div>
      <CrewsOffNote />
      <PageHeader eyebrow={t('directoryEyebrow')} title={t('title')} actions={<ButtonLink to="/crews/new">{t('start')}</ButtonLink>}>{t('intro')}</PageHeader>
      <Invites />
      <div role="search" aria-label={t('filtersLabel')} className="mb-6 flex flex-wrap items-end gap-3">
        <label className="flex min-w-[12rem] flex-1 flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('filterName')}
          <input type="search" className={`${inputClass} normal-case tracking-normal`} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="flex min-w-[12rem] flex-1 flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('filterPlace')}
          <input type="search" className={`${inputClass} normal-case tracking-normal`} value={place} onChange={(e) => setPlace(e.target.value)} />
        </label>
        <button type="button" aria-pressed={remote} onClick={() => setRemote(!remote)} className={`${toggle} ${remote ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-text'}`}>{t('filterRemote')}</button>
        <button type="button" aria-pressed={mine} onClick={() => setMine(!mine)} className={`${toggle} ${mine ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-text'}`}>{t('filterMine')}</button>
      </div>
      {isLoading || !data ? <Skeleton className="h-72" /> : shown.length === 0 ? (
        <EmptyState title={data.length ? t('noMatch') : t('none')} action={data.length ? undefined : <ButtonLink to="/crews/new" variant="secondary">{t('start')}</ButtonLink>}>
          {data.length ? t('noMatchBody') : t('noneBody')}
        </EmptyState>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-label={t('listLabel')}>
          {shown.map((c) => <li key={c.id}><CrewCardView crew={c} /></li>)}
        </ul>
      )}
    </div>
  );
}
