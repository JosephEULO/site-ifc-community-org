import { useCallback, useEffect, useState } from 'react';
import { Button, Card, EmptyState, PageHeader, Skeleton, canModerate, moduleNamespace, useT, useViewer } from '@/core/public';
import { createPath, getPath, listManaged, removePath, saveSteps, updatePath, type PathLevel, type PathSummary, type Step, type StepKind } from '../client/api';

const KINDS: StepKind[] = ['lesson', 'resource', 'event', 'challenge', 'video'];
const LEVELS: PathLevel[] = ['beginner', 'intermediate', 'advanced'];
const field = 'w-full border border-line bg-surface-2 px-3 py-2 text-sm';

export interface ManageApi {
  listManaged: typeof listManaged; createPath: typeof createPath; updatePath: typeof updatePath;
  removePath: typeof removePath; getPath: typeof getPath; saveSteps: typeof saveSteps;
}
const API: ManageApi = { listManaged, createPath, updatePath, removePath, getPath, saveSteps };

/** Learning paths › Manage (moderators and the Super Admin): write paths, order their steps, publish them. */
export default function ManageScreen({ api = API, confirm = (m: string) => window.confirm(m) }: { api?: ManageApi; confirm?: (m: string) => boolean }) {
  const { t } = useT(moduleNamespace('learning_paths'));
  const { viewer } = useViewer();
  const team = canModerate(viewer);
  const [paths, setPaths] = useState<PathSummary[] | null | undefined>(undefined);
  const [editing, setEditing] = useState<PathSummary | 'new' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const reload = useCallback(() => api.listManaged().then((r) => setPaths(r.ok ? r.value.paths : null), () => setPaths(null)), [api]);
  useEffect(() => { if (team) void reload(); }, [reload, team]);

  if (!team) return <EmptyState page title={t('manage.title')}>{t('manage.teamOnly')}</EmptyState>;
  const say = (r: { ok: boolean; error?: { errors: string[] } }) => setNote(r.ok ? t('manage.saved') : t('manage.failed', { reason: r.error?.errors.join(' ') ?? '' }));

  return (
    <>
      <PageHeader title={t('manage.title')} actions={<Button onClick={() => setEditing('new')}>{t('manage.new')}</Button>}>{t('manage.intro')}</PageHeader>
      {note && <p role="status" className="mb-4 text-sm">{note}</p>}
      {editing && (
        <PathEditor key={editing === 'new' ? 'new' : editing.id} path={editing === 'new' ? null : editing} api={api}
          onDone={async (r) => { if (r) say(r); setEditing(null); await reload(); }} />
      )}
      {paths === undefined && <Skeleton className="h-40" />}
      {paths === null && <p role="alert">{t('list.failed')}</p>}
      {paths?.length === 0 && !editing && <EmptyState title={t('list.empty')} />}
      <ul className="flex flex-col gap-3">
        {paths?.map((p) => (
          <Card as="li" key={p.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="label-caps text-xs text-tungsten">{p.status === 'published' ? t('manage.published') : t('manage.draft')} · {t(`level.${p.level}`)}</p>
              <h2 className="text-lg font-medium">{p.title}</h2>
              <p className="text-xs text-muted">{t('manage.stats', { steps: p.steps, started: p.started ?? 0, finished: p.finished ?? 0 })}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setEditing(p)}>{t('manage.edit')}</Button>
              <Button size="sm" variant="secondary" onClick={async () => { say(await api.updatePath(p.id, { status: p.status === 'published' ? 'draft' : 'published' })); await reload(); }}>
                {p.status === 'published' ? t('manage.unpublish') : t('manage.publish')}
              </Button>
              <Button size="sm" variant="danger" onClick={async () => { if (!confirm(t('manage.removeConfirm', { title: p.title }))) return; say(await api.removePath(p.id)); await reload(); }}>{t('manage.remove')}</Button>
            </div>
          </Card>
        ))}
      </ul>
    </>
  );
}

type Done = (r: { ok: boolean; error?: { errors: string[] } } | null) => void | Promise<void>;

function PathEditor({ path, api, onDone }: { path: PathSummary | null; api: ManageApi; onDone: Done }) {
  const { t } = useT(moduleNamespace('learning_paths'));
  const [title, setTitle] = useState(path?.title ?? '');
  const [slug, setSlug] = useState(path?.slug ?? '');
  const [summary, setSummary] = useState(path?.summary ?? '');
  const [level, setLevel] = useState<PathLevel>(path?.level ?? 'beginner');
  const [steps, setSteps] = useState<Step[] | undefined>(path ? undefined : []);
  useEffect(() => {
    if (path) void api.getPath(path.slug).then((r) => setSteps(r.ok ? r.value.steps : []));
  }, [api, path]);

  const setStep = (i: number, s: Partial<Step>) => setSteps((all) => all?.map((x, j) => (j === i ? { ...x, ...s } : x)));
  const move = (i: number, by: number) => setSteps((all) => {
    if (!all) return all;
    const next = [...all];
    const [s] = next.splice(i, 1);
    if (!s) return all;
    next.splice(Math.max(0, Math.min(next.length, i + by)), 0, s);
    return next;
  });

  const save = async () => {
    const fields = { title, slug: slug || undefined, summary, level };
    const r = path ? await api.updatePath(path.id, fields) : await api.createPath(fields);
    if (!r.ok) return onDone(r);
    const id = path ? path.id : (r.value as { id: string }).id;
    const s = await api.saveSteps(id, (steps ?? []).map(({ id: sid, kind, title: st, refId, url, body }) => ({ id: sid, kind, title: st, refId, url, body })));
    return onDone(s);
  };

  return (
    <Card className="mb-6 flex flex-col gap-3 p-5">
      <label className="text-sm">{t('manage.fieldTitle')}<input className={field} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} /></label>
      <label className="text-sm">{t('manage.fieldSlug')}<input className={field} value={slug} onChange={(e) => setSlug(e.target.value)} maxLength={60} /></label>
      <label className="text-sm">{t('manage.fieldSummary')}<textarea className={field} value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={600} rows={2} /></label>
      <label className="text-sm">{t('manage.fieldLevel')}
        <select className={field} value={level} onChange={(e) => setLevel(e.target.value as PathLevel)}>
          {LEVELS.map((l) => <option key={l} value={l}>{t(`level.${l}`)}</option>)}
        </select>
      </label>
      <h3 className="mt-2 font-medium">{t('manage.steps')}</h3>
      {steps === undefined && <Skeleton className="h-20" />}
      <ol className="flex flex-col gap-3">
        {steps?.map((s, i) => (
          <li key={s.id ?? `new-${i}`} className="flex flex-col gap-2 border border-line p-3">
            <div className="flex flex-wrap gap-2">
              <label className="text-sm">{t('manage.stepKind')}
                <select className={field} value={s.kind} onChange={(e) => setStep(i, { kind: e.target.value as StepKind })}>
                  {KINDS.map((k) => <option key={k} value={k}>{t(`kind.${k}`)}</option>)}
                </select>
              </label>
              <label className="min-w-48 flex-1 text-sm">{t('manage.stepTitle')}<input className={field} value={s.title} onChange={(e) => setStep(i, { title: e.target.value })} maxLength={120} /></label>
            </div>
            {['resource', 'event', 'challenge'].includes(s.kind) && <label className="text-sm">{t('manage.stepRef')}<input className={field} value={s.refId ?? ''} onChange={(e) => setStep(i, { refId: e.target.value })} /></label>}
            {s.kind === 'video' && <label className="text-sm">{t('manage.stepUrl')}<input className={field} value={s.url ?? ''} onChange={(e) => setStep(i, { url: e.target.value })} inputMode="url" /></label>}
            {s.kind === 'lesson' && <label className="text-sm">{t('manage.stepBody')}<textarea className={field} value={s.body ?? ''} onChange={(e) => setStep(i, { body: e.target.value })} rows={3} maxLength={4000} /></label>}
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)}>{t('manage.up')}</Button>
              <Button size="sm" variant="ghost" disabled={i === (steps.length - 1)} onClick={() => move(i, 1)}>{t('manage.down')}</Button>
              <Button size="sm" variant="ghost" onClick={() => setSteps((all) => all?.filter((_, j) => j !== i))}>{t('manage.removeStep')}</Button>
            </div>
          </li>
        ))}
      </ol>
      <div><Button size="sm" variant="secondary" disabled={steps === undefined} onClick={() => setSteps((all) => [...(all ?? []), { kind: 'lesson', title: '', body: '' }])}>{t('manage.addStep')}</Button></div>
      <div className="flex gap-2">
        <Button onClick={save} disabled={!title.trim() || steps === undefined}>{t('manage.save')}</Button>
        <Button variant="secondary" onClick={() => onDone(null)}>{t('manage.cancel')}</Button>
      </div>
    </Card>
  );
}
