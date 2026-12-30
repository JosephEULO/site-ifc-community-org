import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button, Card, EmptyState, PageHeader, Skeleton, fmtDate, moduleNamespace, useT } from '@/core/public';
import { answerRequest, getMine, saveMentorProfile, splitList, type Mine, type Pair } from '../client/api';

const field = 'w-full border border-line bg-surface-2 px-3 py-2 text-sm';
export interface MineApi { getMine: typeof getMine; saveMentorProfile: typeof saveMentorProfile; answerRequest: typeof answerRequest }
// One object for every render: an inline default would be new each time and reload in a loop.
const API: MineApi = { getMine, saveMentorProfile, answerRequest };

/** My mentoring: Be a mentor, requests to and from me, and my pairings. */
export default function MyMentoringScreen({ api = API }: { api?: MineApi }) {
  const { t } = useT(moduleNamespace('mentorship'));
  const [mine, setMine] = useState<Mine | null | undefined>(undefined);
  const [say, setSay] = useState<string | null>(null);
  const reload = useCallback(() => api.getMine().then((r) => setMine(r.ok ? r.value : null), () => setMine(null)), [api]);
  useEffect(() => { void reload(); }, [reload]);
  if (mine === undefined) return <Skeleton className="h-80" />;
  if (mine === null) return <p role="alert">{t('mentors.failed')}</p>;

  const answer = async (id: string, action: 'accept' | 'decline' | 'withdraw') => {
    const r = await api.answerRequest(id, action);
    setSay(r.ok ? t(`me.answered.${r.value.status}`) : r.error.errors.join(' '));
    await reload();
  };
  const other = (p: Pair & { you: 'mentor' | 'mentee' }) => {
    const name = (p.you === 'mentor' ? p.mentee : p.mentor)?.name ?? t('me.away');
    return p.you === 'mentor' ? t('me.mentoring', { name }) : t('me.mentoredBy', { name });
  };

  return (
    <>
      <p className="mb-4 text-sm"><Link to="/learn/mentors" className="underline">{t('me.back')}</Link></p>
      <PageHeader title={t('me.title')}>{t('me.intro')}</PageHeader>
      {say && <p role="status" className="mb-4 text-sm">{say}</p>}

      <section aria-labelledby="pairs" className="mb-10">
        <h2 id="pairs" className="mb-3 font-display text-3xl">{t('me.pairs')}</h2>
        {mine.pairs.length === 0 ? <EmptyState title={t('me.noPairs')} /> : (
          <ul className="flex flex-col gap-2">
            {mine.pairs.map((p) => (
              <Card as="li" key={p.id} className="flex items-center justify-between gap-2 p-4">
                <div>
                  <p className="font-medium">{other(p)}</p>
                  <p className="text-xs text-muted">{p.status === 'active' ? t('me.since', { date: fmtDate(p.startedAt) }) : t('me.ended')}</p>
                </div>
                <Link to={`/learn/mentors/pairs/${p.id}`} className="inline-flex min-h-11 items-center text-sm underline">{t('me.open')}</Link>
              </Card>
            ))}
          </ul>
        )}
      </section>

      {mine.received.length > 0 && (
        <section aria-labelledby="received" className="mb-10">
          <h2 id="received" className="mb-3 font-display text-3xl">{t('me.received')}</h2>
          <ul className="flex flex-col gap-2">
            {mine.received.map((r) => (
              <Card as="li" key={r.id} className="flex flex-col gap-2 p-4">
                <p className="font-medium">{r.other?.name ?? t('me.away')}</p>
                <p className="whitespace-pre-line text-sm">{r.note}</p>
                <div className="flex gap-2">
                  <Button onClick={() => answer(r.id, 'accept')}>{t('me.accept')}</Button>
                  <Button variant="secondary" onClick={() => answer(r.id, 'decline')}>{t('me.decline')}</Button>
                </div>
              </Card>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="sent" className="mb-10">
        <h2 id="sent" className="mb-3 font-display text-3xl">{t('me.sent')}</h2>
        {mine.sent.length === 0 ? <p className="text-sm text-muted">{t('me.noSent')}</p> : (
          <ul className="flex flex-col gap-2">
            {mine.sent.map((r) => (
              <Card as="li" key={r.id} className="flex items-center justify-between gap-2 p-4">
                <p className="text-sm"><span className="font-medium">{r.other?.name ?? t('me.away')}</span> · {t(`me.status.${r.status}`)}</p>
                {r.status === 'pending' && <Button variant="ghost" onClick={() => answer(r.id, 'withdraw')}>{t('me.withdraw')}</Button>}
              </Card>
            ))}
          </ul>
        )}
      </section>

      <BeAMentor current={mine.mentor} save={async (p) => { const r = await api.saveMentorProfile(p); setSay(r.ok ? t(`me.saved.${r.value.status}`) : r.error.errors.join(' ')); await reload(); }} />
    </>
  );
}

function BeAMentor({ current, save }: { current: Mine['mentor']; save: (p: { topics: string[]; roles: string[]; bio: string; capacity: number; paused?: boolean }) => Promise<void> }) {
  const { t } = useT(moduleNamespace('mentorship'));
  const [topics, setTopics] = useState(current?.topics.join(', ') ?? '');
  const [roles, setRoles] = useState(current?.roles.join(', ') ?? '');
  const [bio, setBio] = useState(current?.bio ?? '');
  const [capacity, setCapacity] = useState(current?.capacity ?? 2);
  const fields = () => ({ topics: splitList(topics), roles: splitList(roles, 6), bio, capacity });
  if (current?.status === 'removed') return <section aria-labelledby="be"><h2 id="be" className="mb-3 font-display text-3xl">{t('me.be')}</h2><p className="text-sm">{t('me.removed')}</p></section>;
  return (
    <section aria-labelledby="be">
      <h2 id="be" className="mb-1 font-display text-3xl">{t('me.be')}</h2>
      <p className="mb-3 text-sm text-muted">{current ? t(`me.mentorStatus.${current.status}`) : t('me.beIntro')}</p>
      <Card className="flex flex-col gap-3 p-5">
        <label className="text-sm">{t('me.topics')}<input className={field} value={topics} onChange={(e) => setTopics(e.target.value)} /></label>
        <label className="text-sm">{t('me.roles')}<input className={field} value={roles} onChange={(e) => setRoles(e.target.value)} /></label>
        <label className="text-sm">{t('me.bio')}<textarea className={field} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={800} rows={3} /></label>
        <label className="text-sm">{t('me.capacity')}<input className={field} type="number" min={1} max={10} value={capacity} onChange={(e) => setCapacity(Math.max(1, Math.min(10, Number(e.target.value) || 1)))} /></label>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!splitList(topics).length} onClick={() => save(fields())}>{current ? t('me.update') : t('me.offer')}</Button>
          {current?.status === 'approved' && <Button variant="secondary" onClick={() => save({ ...fields(), paused: true })}>{t('me.pause')}</Button>}
          {current?.status === 'paused' && <Button variant="secondary" onClick={() => save(fields())}>{t('me.resume')}</Button>}
        </div>
      </Card>
    </section>
  );
}
