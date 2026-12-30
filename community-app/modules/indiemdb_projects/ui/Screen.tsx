/**
 * Publish to IndieMDb (indiemdb_projects). Project owners publish a project as a page on IndieMDb and see who on the team
 * has agreed to be named; team members say yes or no to being named. Nobody is named until they say yes. Below Creator the
 * page is a preview (KitScreen adds the note): publishing is off, but answering for your own credits always works.
 * Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useState } from 'react';
import { Button, ButtonLink, Card, EmptyState, PageHeader, Skeleton, isSignedIn, isSwitchOn, moduleNamespace, useT, useViewer } from '@/core/public';
import { projectsApi, type Answer, type Mine, type ProjectsApi } from '../client/api';

const NS = moduleNamespace('indiemdb_projects');
const tap = 'min-h-11';

export default function Screen({ api = projectsApi }: { api?: ProjectsApi }) {
  const siteOn = isSwitchOn('app_indiemdb');
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [data, setData] = useState<Mine | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => setData(await api.mine()), [api]);
  useEffect(() => { if (signedIn && siteOn) void load(); }, [load, signedIn, siteOn]);

  const header = <PageHeader eyebrow={t('screen.eyebrow')} title={t('screen.title')}>{t('screen.intro')}</PageHeader>;
  // The kit gates one level deep: this page is under the connector, which is under the IndieMDb site switch.
  if (!siteOn) return <EmptyState page title={t('off.title')}>{t('off.body')}</EmptyState>;
  if (!signedIn) return <>{header}<EmptyState title={t('signIn.title')} action={<ButtonLink to="/sign-in" className={tap}>{t('signIn.action')}</ButtonLink>}>{t('signIn.body')}</EmptyState></>;
  if (data === undefined) return <>{header}<Skeleton className="h-48" /></>;
  if (data === null) return <>{header}<p role="alert">{t('screen.failed')}</p></>;

  const act = async (key: string, run: () => Promise<boolean>) => {
    setBusy(key); setFailed(false);
    if (await run()) await load(); else setFailed(true);
    setBusy(null);
  };
  const answerLabel = (a: Answer | null) => (a === 'yes' ? t('answer.yes') : a === 'no' ? t('answer.no') : t('answer.none'));
  return (
    <>
      {header}
      {failed && <p role="alert" className="mb-4 text-sm">{t('screen.saveFailed')}</p>}
      <section aria-labelledby="imdb-owned" className="mb-8">
        <h2 id="imdb-owned" className="mb-3 text-lg">{t('owned.title')}</h2>
        {data.owned.length === 0 ? <p className="text-sm text-muted">{t('owned.empty')}</p> : (
          <ul className="grid gap-3">
            {data.owned.map((p) => {
              const named = p.team.filter((m) => m.answer === 'yes').length;
              return (
                <li key={p.id}>
                  <Card className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="min-w-0 break-words font-medium">{p.title}</span>
                      <Button className={tap} variant={p.published ? 'secondary' : undefined} disabled={busy !== null || (!p.published && (data.access !== 'full' || !p.allowed))}
                        onClick={() => act(p.id, () => api.publish(p.id, !p.published))}>
                        {p.published ? t('owned.unpublish') : t('owned.publish')}
                      </Button>
                    </div>
                    <p className="mt-1 text-sm text-muted">{p.published ? t('owned.isPublished') : t('owned.notPublished')} {t('owned.named', { named, count: p.team.length })}</p>
                    {!p.allowed && <p className="mt-1 text-sm">{t('owned.notAllowed')}</p>}
                    {p.team.length > 0 && (
                      <ul className="mt-2 grid gap-1 text-sm">
                        {p.team.map((m) => <li key={m.handle} className="break-words">{m.name}{m.role ? ` (${m.role})` : ''}: {answerLabel(m.answer)}</li>)}
                      </ul>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section aria-labelledby="imdb-credited">
        <h2 id="imdb-credited" className="mb-1 text-lg">{t('credited.title')}</h2>
        <p className="mb-3 text-sm text-muted">{t('credited.intro')}</p>
        {data.credited.length === 0 ? <p className="text-sm text-muted">{t('credited.empty')}</p> : (
          <ul className="grid gap-3">
            {data.credited.map((c) => (
              <li key={c.id}>
                <Card className="p-4">
                  <p className="break-words font-medium">{c.title}</p>
                  <p className="text-sm text-muted">{[c.role, c.owner_name ? t('credited.by', { name: c.owner_name }) : null].filter(Boolean).join(' · ')}</p>
                  <p className="mt-1 text-sm">{answerLabel(c.answer)}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button className={tap} disabled={busy !== null || c.answer === 'yes'} onClick={() => act(c.id + ':yes', () => api.answer(c.id, 'yes'))}>{t('credited.sayYes')}</Button>
                    <Button className={tap} variant="secondary" disabled={busy !== null || c.answer === 'no'} onClick={() => act(c.id + ':no', () => api.answer(c.id, 'no'))}>{t('credited.sayNo')}</Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
