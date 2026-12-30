import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Button, ButtonLink, Card, EmptyState, PageHeader, Skeleton, moduleNamespace, useT } from '@/core/public';
import { getPath, startPath, stepHref, tickStep, type PathSummary, type Step } from '../client/api';

type Loaded = { path: PathSummary; steps: Step[] };
export interface PathApi { getPath: typeof getPath; startPath: typeof startPath; tickStep: typeof tickStep }
// One object for every render: an inline default would be new each time and reload the path in a loop.
const API: PathApi = { getPath, startPath, tickStep };

/** One path: its steps in order, each with Mark done, and the member's progress. */
export default function PathScreen({ slug: given, api = API }: { slug?: string; api?: PathApi }) {
  const { t } = useT(moduleNamespace('learning_paths'));
  const params = useParams();
  const slug = given ?? params.slug ?? '';
  const [data, setData] = useState<Loaded | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(() => api.getPath(slug).then((r) => setData(r.ok ? r.value : null), () => setData(null)), [api, slug]);
  useEffect(() => { void reload(); }, [reload]);

  if (data === undefined) return <Skeleton className="h-80" />;
  if (data === null) return <EmptyState page title={t('path.notFound')} action={<ButtonLink to="/learn/paths" variant="secondary">{t('path.back')}</ButtonLink>}>{t('path.notFoundBody')}</EmptyState>;
  const { path, steps } = data;
  const done = steps.filter((s) => s.done).length;

  const start = async () => { const r = await api.startPath(slug); setFailed(!r.ok); if (r.ok) await reload(); };
  const tick = async (s: Step) => {
    if (!s.id) return;
    const r = await api.tickStep(s.id, !s.done);
    setFailed(!r.ok);
    if (r.ok) await reload();
  };

  return (
    <>
      <p className="mb-4 text-sm"><Link to="/learn/paths" className="underline">{t('path.back')}</Link></p>
      <PageHeader eyebrow={t(`level.${path.level}`)} title={path.title}>{path.summary}</PageHeader>
      {path.status === 'draft' && <p role="note" className="mb-4 text-sm text-tungsten">{t('path.draft')}</p>}
      <div className="mb-6 flex flex-wrap items-center gap-3">
        {path.completedAt
          ? <p className="font-medium" data-testid="finished">{t('path.finished')}</p>
          : path.startedAt
            ? <p className="text-sm text-muted">{t('path.started')} · {t('path.progress', { done, steps: steps.length })}</p>
            : <Button onClick={start}>{t('path.start')}</Button>}
      </div>
      {failed && <p role="alert" className="mb-4">{t('path.failed')}</p>}
      <ol className="flex flex-col gap-3">
        {steps.map((s) => {
          const href = stepHref(s);
          return (
            <Card as="li" key={s.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="label-caps text-xs text-tungsten">{s.position}. {t(`kind.${s.kind}`)}</p>
                <h2 className="text-lg font-medium">{s.title}</h2>
                {s.kind === 'lesson' && s.body && <p className="mt-2 whitespace-pre-line text-sm">{s.body}</p>}
                {href && (s.kind === 'video'
                  ? <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm underline">{t('path.open')}</a>
                  : <Link to={href} className="inline-flex min-h-11 items-center text-sm underline">{t('path.open')}</Link>)}
              </div>
              <Button variant={s.done ? 'secondary' : 'primary'} aria-pressed={Boolean(s.done)} onClick={() => tick(s)}>
                {s.done ? t('path.markNotDone') : t('path.markDone')}
              </Button>
            </Card>
          );
        })}
      </ol>
    </>
  );
}
