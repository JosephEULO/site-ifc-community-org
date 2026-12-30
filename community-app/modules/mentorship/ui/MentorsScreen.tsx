import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, PageHeader, Skeleton, canModerate, moduleNamespace, useT, useViewer } from '@/core/public';
import { listMentors, sendRequest, type Mentor } from '../client/api';

const field = 'w-full border border-line bg-surface-2 px-3 py-2 text-sm';
export interface MentorsApi { listMentors: typeof listMentors; sendRequest: typeof sendRequest }
// One object for every render: an inline default would be new each time and reload in a loop.
const API: MentorsApi = { listMentors, sendRequest };

/** Level-Up › Mentors: approved mentors with room for a mentee, and a short request to one. */
export default function MentorsScreen({ api = API }: { api?: MentorsApi }) {
  const { t } = useT(moduleNamespace('mentorship'));
  const { viewer } = useViewer();
  const [topic, setTopic] = useState('');
  const [mentors, setMentors] = useState<Mentor[] | null | undefined>(undefined);
  const [asking, setAsking] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const load = useCallback((q: string) => api.listMentors(q).then((r) => setMentors(r.ok ? r.value.mentors : null), () => setMentors(null)), [api]);
  useEffect(() => { void load(''); }, [load]);

  const send = async (m: Mentor) => {
    const r = await api.sendRequest(m.id, note);
    setSaid(r.ok ? t('mentors.sent', { name: m.name }) : r.error.errors.join(' '));
    if (r.ok) { setAsking(null); setNote(''); }
  };
  const actions = (
    <div className="flex flex-wrap gap-2">
      <ButtonLink to="/learn/mentors/me" variant="secondary">{t('mentors.mine')}</ButtonLink>
      {canModerate(viewer) && <ButtonLink to="/learn/mentors/manage" variant="secondary">{t('mentors.manage')}</ButtonLink>}
    </div>
  );
  return (
    <>
      <PageHeader eyebrow={t('mentors.eyebrow')} title={t('mentors.title')} actions={actions}>{t('mentors.intro')}</PageHeader>
      <form className="mb-6 flex gap-2" onSubmit={(e) => { e.preventDefault(); void load(topic); }}>
        <label className="flex-1 text-sm">{t('mentors.topic')}<input className={field} value={topic} onChange={(e) => setTopic(e.target.value)} /></label>
        <Button type="submit" variant="secondary" className="self-end">{t('mentors.search')}</Button>
      </form>
      {said && <p role="status" className="mb-4 text-sm">{said}</p>}
      {mentors === undefined && <Skeleton className="h-40" />}
      {mentors === null && <p role="alert">{t('mentors.failed')}</p>}
      {mentors?.length === 0 && <EmptyState title={t('mentors.empty')} action={<ButtonLink to="/learn/mentors/me" variant="secondary">{t('mentors.become')}</ButtonLink>}>{t('mentors.emptyBody')}</EmptyState>}
      <ul className="grid gap-4 sm:grid-cols-2">
        {mentors?.map((m) => (
          <Card as="li" key={m.id} className="flex flex-col gap-2 p-5">
            <h2 className="font-display text-2xl break-words">{m.handle ? <Link to={`/members/${m.handle}`} className="hover:underline">{m.name}</Link> : m.name}</h2>
            {m.roles.length > 0 && <p className="text-sm text-muted">{m.roles.join(' · ')}</p>}
            <ul className="flex flex-wrap gap-1" aria-label={t('mentors.topics')}>{m.topics.map((x) => <li key={x} className="border border-line px-2 py-0.5 text-xs">{x}</li>)}</ul>
            {m.bio && <p className="text-sm">{m.bio}</p>}
            <p className="text-xs text-muted">{t('mentors.open', { count: m.open ?? 0 })}</p>
            {asking === m.id ? (
              <div className="flex flex-col gap-2">
                <label className="text-sm">{t('mentors.note')}<textarea className={field} value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} rows={3} /></label>
                <div className="flex gap-2">
                  <Button disabled={!note.trim()} onClick={() => send(m)}>{t('mentors.send')}</Button>
                  <Button variant="secondary" onClick={() => setAsking(null)}>{t('mentors.cancel')}</Button>
                </div>
              </div>
            ) : <div><Button onClick={() => { setAsking(m.id); setSaid(null); }}>{t('mentors.ask')}</Button></div>}
          </Card>
        ))}
      </ul>
    </>
  );
}
