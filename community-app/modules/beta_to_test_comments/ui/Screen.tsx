/**
 * Pilot HQ › To test comments (beta_to_test_comments): one To test item and its comment thread, at
 * /beta-hq/to-test/:itemId. Members read and post plain-text comments and take down their own; a Moderator or the
 * Super Admin can take down anyone's. The team's comments are marked. Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, Icon, PageHeader, Skeleton, fmtDateTime, isSignedIn, moduleNamespace, useT, useViewer } from '@/core/public';
import { commentsApi, type CommentsApi, type Thread } from '../client/api';

const NS = moduleNamespace('beta_to_test_comments');
const MAX = 1000;
const tap = 'min-h-11';

export default function Screen({ api = commentsApi }: { api?: CommentsApi }) {
  const { t } = useT(NS);
  const { itemId = '' } = useParams();
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [data, setData] = useState<Thread | 'missing' | 'off' | null | undefined>(undefined);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const boxId = useId();
  const load = useCallback(async () => setData(await api.thread(itemId)), [api, itemId]);
  useEffect(() => { if (signedIn) void load(); }, [load, signedIn]);

  const back = (
    <Link to="/beta-hq/to-test" className={`${tap} inline-flex items-center gap-1 text-sm text-muted hover:text-text`}>
      <Icon name="arrow" className="size-4 rotate-180" />{t('back')}
    </Link>
  );
  if (!signedIn) {
    return <>{back}<EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState></>;
  }
  if (data === undefined) return <>{back}<Skeleton className="h-64" /></>;
  // To test (or Pilot HQ) switched off while this page's own switch is on: say so, not that the item is gone.
  if (data === 'off') return <>{back}<EmptyState title={t('off.title')}>{t('off.body')}</EmptyState></>;
  if (data === 'missing') return <>{back}<EmptyState title={t('missing.title')}>{t('missing.body')}</EmptyState></>;
  if (data === null) {
    return <>{back}<EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => { setData(undefined); void load(); }}>{t('retry')}</Button>}>{null}</EmptyState></>;
  }

  const post = async () => {
    setBusy(true); setProblem(null); setSaid(null);
    const r = await api.post(data.item.id, text);
    setBusy(false);
    if (!r.ok) { setProblem(r.message ?? t('failed')); return; }
    setText(''); setSaid(t('posted'));
    void load();
  };
  const remove = async (id: string) => {
    if (await api.remove(id)) { setSaid(t('removed')); void load(); } else setProblem(t('removeFailed'));
  };

  return (
    <>
      {back}
      <PageHeader eyebrow={t('eyebrow')} title={data.item.title}>{data.item.steps || null}</PageHeader>
      {data.item.link && (
        <p className="mb-4"><Link to={data.item.link} className={`${tap} inline-flex items-center gap-1 text-sm text-tungsten hover:underline`}>{t('open')}<Icon name="arrow" className="size-4" /></Link></p>
      )}
      <section aria-labelledby={`${boxId}-h`} className="space-y-4">
        <h2 id={`${boxId}-h`} className="font-display text-xl">{t('heading', { count: data.comments.length })}</h2>
        {data.comments.length === 0 && <p className="text-sm text-muted">{t('empty')}</p>}
        <ol className="space-y-3">
          {data.comments.map((c) => (
            <li key={c.id}>
              <Card as="article" className={`p-4 ${c.author.team ? 'border-tungsten' : ''}`}>
                <p className="flex flex-wrap items-center gap-x-2 text-sm">
                  {c.author.handle ? <Link to={`/members/${c.author.handle}`} className={`${tap} inline-flex items-center font-medium hover:text-tungsten`}>{c.author.name}</Link> : <span className="font-medium">{c.author.name}</span>}
                  {c.author.team && <span className="label-caps text-xs text-tungsten">{t('team')}</span>}
                  <span className="text-xs text-muted">{fmtDateTime(c.created_at)}</span>
                </p>
                <p className="mt-1 whitespace-pre-line text-sm">{c.body}</p>
                {c.can_remove && (
                  <Button variant="ghost" className={`${tap} mt-1`} onClick={() => void remove(c.id)}>{c.mine ? t('delete') : t('takeDown')}</Button>
                )}
              </Card>
            </li>
          ))}
        </ol>
        {data.item.retired ? (
          <p className="text-sm text-muted">{t('closed')}</p>
        ) : (
          <div className="space-y-2">
            <label htmlFor={boxId} className="block text-sm">{t('label')}</label>
            <textarea id={boxId} value={text} maxLength={MAX} rows={3} onChange={(e) => setText(e.target.value)} aria-describedby={`${boxId}-hint`}
              className="w-full border border-line bg-surface-2 p-2 text-sm" />
            <p id={`${boxId}-hint`} className="text-xs text-muted">{t('hint', { left: MAX - text.length })}</p>
            <Button className={tap} disabled={busy || !text.trim()} onClick={() => void post()}>{t('post')}</Button>
          </div>
        )}
        {said && <p role="status" className="text-sm text-tungsten">{said}</p>}
        {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
      </section>
    </>
  );
}
