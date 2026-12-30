import { useEffect, useState } from 'react';
import { ButtonLink, Card, EmptyState, PageHeader, Skeleton, canModerate, moduleNamespace, useT, useViewer } from '@/core/public';
import { listPaths, type PathSummary } from '../client/api';

/** Level-Up › Paths: every published path, with the member's own progress. */
export default function PathsScreen({ load = listPaths }: { load?: typeof listPaths }) {
  const { t } = useT(moduleNamespace('learning_paths'));
  const { viewer } = useViewer();
  const [paths, setPaths] = useState<PathSummary[] | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    load().then((r) => { if (live) setPaths(r.ok ? r.value.paths : null); }, () => { if (live) setPaths(null); });
    return () => { live = false; };
  }, [load]);
  const actions = canModerate(viewer) ? <ButtonLink to="/learn/paths/manage" variant="secondary">{t('list.manage')}</ButtonLink> : undefined;
  return (
    <>
      <PageHeader eyebrow={t('list.eyebrow')} title={t('list.title')} actions={actions}>{t('list.intro')}</PageHeader>
      {paths === undefined && <Skeleton className="h-40" />}
      {paths === null && <p role="alert">{t('list.failed')}</p>}
      {paths?.length === 0 && <EmptyState title={t('list.empty')}>{t('list.emptyBody')}</EmptyState>}
      {paths && paths.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2">
          {paths.map((p) => (
            <Card as="li" key={p.id} className="flex flex-col gap-3 p-5">
              <p className="label-caps text-xs text-tungsten">{t(`level.${p.level}`)} · {t('list.steps', { count: p.steps })}</p>
              <h2 className="font-display text-2xl">{p.title}</h2>
              {p.summary && <p className="text-sm text-muted">{p.summary}</p>}
              {p.startedAt && (
                <div>
                  <div className="h-2 w-full overflow-hidden rounded bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={p.steps} aria-valuenow={p.done} aria-label={t('list.progress', { done: p.done, steps: p.steps })}>
                    <div className="h-full bg-tungsten" style={{ width: `${p.steps ? Math.round((p.done / p.steps) * 100) : 0}%` }} />
                  </div>
                  <p className="mt-1 text-xs text-muted">{p.completedAt ? t('list.finished') : t('list.progress', { done: p.done, steps: p.steps })}</p>
                </div>
              )}
              <div className="mt-auto"><ButtonLink to={`/learn/paths/${p.slug}`} variant="secondary" size="sm">{t('list.open')}</ButtonLink></div>
            </Card>
          ))}
        </ul>
      )}
    </>
  );
}
