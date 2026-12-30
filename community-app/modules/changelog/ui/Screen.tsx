/**
 * The public /changelog (changelog): the fixes and features the team ships, each crediting the members whose bug reports
 * or ideas led to it (opt-out). Anyone can read it. With comments (changelog_comments) on, members comment, add 👏, tap
 * ✓ Works for me on a fix and turn their own comment into a bug report; guests see the counts. The Super Admin writes,
 * publishes and retires items here. Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Button, ButtonLink, Card, EmptyState, Icon, PageHeader, Skeleton, fmtDate, fmtNumber, isSignedIn, moduleNamespace, useT, useViewer } from '@/core/public';
import { KINDS, changelogApi, linksText, parseLinks, type ChangelogApi, type Changelog, type Comment, type Draft, type Item, type Kind } from '../client/api';

const NS = moduleNamespace('changelog');
const tap = 'min-h-11';
const input = 'w-full border border-line bg-[var(--color-input)] px-3 py-3 text-sm text-text placeholder:text-muted focus:border-tungsten focus:outline-none';
const label = 'mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted';
const day = (d: string) => fmtDate(`${d}T12:00:00Z`, { year: 'numeric', month: 'short', day: 'numeric' });
type Run = (go: () => Promise<{ ok: boolean; message?: string }>, done?: string) => Promise<boolean>;

export default function Screen({ api = changelogApi }: { api?: ChangelogApi }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const signedIn = isSignedIn(viewer);
  const [data, setData] = useState<Changelog | null | undefined>(undefined);
  const [hideCredit, setHideCredit] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => setData(await api.list()), [api]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (signedIn) void api.myCredit().then(setHideCredit); }, [api, signedIn]);

  const run: Run = async (go, done) => {
    setBusy(true);
    const r = await go();
    setNote(r.ok ? (done ?? null) : (r.message || t('failed')));
    if (r.ok) await load();
    setBusy(false);
    return r.ok;
  };

  return (
    <>
      <PageHeader eyebrow={t('eyebrow')} title={t('title')}>{t('intro')}</PageHeader>
      {note && <p role="status" className="mb-4 text-sm">{note}</p>}
      {signedIn && hideCredit !== null && (
        <Card as="section" aria-labelledby="credit-heading" className="mb-6 p-5">
          <h2 id="credit-heading" className="font-display text-xl">{t('credit.heading')}</h2>
          <p className="mt-1 text-sm">{hideCredit ? t('credit.off') : t('credit.on')}</p>
          <Button variant="secondary" className={`${tap} mt-3`} disabled={busy}
            onClick={async () => { if (await run(() => api.setCredit(!hideCredit), hideCredit ? t('credit.onDone') : t('credit.offDone'))) setHideCredit(!hideCredit); }}>
            {hideCredit ? t('credit.turnOn') : t('credit.turnOff')}
          </Button>
        </Card>
      )}
      {data?.can_edit && <Editor onSave={(d) => run(() => api.add(d), t('edit.added'))} busy={busy} />}
      {data === undefined && <Skeleton className="h-64" />}
      {data === null && <EmptyState title={t('loadFailed')} action={<Button variant="secondary" className={tap} onClick={() => { setData(undefined); void load(); }}>{t('retry')}</Button>}>{null}</EmptyState>}
      {data && data.items.length === 0 && <EmptyState title={t('empty.title')}>{t('empty.body')}</EmptyState>}
      {data && data.items.length > 0 && (
        <ol className="space-y-4">
          {data.items.map((item) => <ItemCard key={item.id} item={item} data={data} api={api} run={run} busy={busy} signedIn={signedIn} />)}
        </ol>
      )}
    </>
  );
}

function ItemCard({ item, data, api, run, busy, signedIn }: { item: Item; data: Changelog; api: ChangelogApi; run: Run; busy: boolean; signedIn: boolean }) {
  const { t } = useT(NS);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const c = item.counts;
  return (
    <li>
      <Card as="article" aria-labelledby={`cl-${item.id}`} className={`p-5 ${item.retired ? 'opacity-60' : ''}`}>
        <p className="label-caps text-xs text-tungsten">
          {t(`kind.${item.kind}`)} · <time dateTime={item.shipped_on}>{day(item.shipped_on)}</time>
          {data.can_edit && !item.published && !item.retired && <span className="ml-2 text-muted">{t('edit.draft')}</span>}
          {data.can_edit && item.retired && <span className="ml-2 text-muted">{t('edit.retiredTag')}</span>}
        </p>
        <h2 id={`cl-${item.id}`} className="mt-1 font-display text-xl">{item.title}</h2>
        {item.body && <p className="mt-2 whitespace-pre-line text-sm">{item.body}</p>}
        {item.credits.length > 0 && (
          <p className="mt-3 text-sm" data-testid="credits"><Icon name="heart" className="mr-1 inline size-4 text-tungsten" />{t('thanks', { names: item.credits.map((x) => x.name).join(', ') })}</p>
        )}
        {data.can_edit && (item.credits_hidden ?? 0) > 0 && <p className="mt-1 text-xs text-muted">{t('edit.hiddenCredits', { count: item.credits_hidden })}</p>}
        {c && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {signedIn && item.mine ? (
              <>
                <Button variant="secondary" className={tap} disabled={busy} aria-pressed={item.mine.clapped} onClick={() => run(() => api.clap(item.id, !item.mine!.clapped))}>
                  <span aria-hidden>👏</span> {t('clap', { count: c.claps, n: fmtNumber(c.claps) })}
                </Button>
                {item.kind === 'fix' && (
                  <Button variant="secondary" className={tap} disabled={busy} aria-pressed={item.mine.works} onClick={() => run(() => api.works(item.id, !item.mine!.works), item.mine!.works ? undefined : t('worksThanks'))}>
                    <Icon name="check" className="size-4" /> {t('works', { count: c.works, n: fmtNumber(c.works) })}
                  </Button>
                )}
                <Button variant="secondary" className={tap} aria-expanded={open} onClick={() => setOpen(!open)}>
                  <Icon name="comment" className="size-4" /> {t('comments.count', { count: c.comments, n: fmtNumber(c.comments) })}
                </Button>
              </>
            ) : (
              <p className="text-sm text-muted" data-testid="counts">
                <span aria-hidden>👏</span> {t('clap', { count: c.claps, n: fmtNumber(c.claps) })}
                {item.kind === 'fix' && <> · {t('works', { count: c.works, n: fmtNumber(c.works) })}</>}
                {' · '}{t('comments.count', { count: c.comments, n: fmtNumber(c.comments) })}
                {!signedIn && <> · <ButtonLink to="/sign-in" variant="secondary" className={`${tap} ml-2`}>{t('signInToJoin')}</ButtonLink></>}
              </p>
            )}
          </div>
        )}
        {open && signedIn && item.published && !item.retired && <Comments item={item} api={api} onChange={() => run(async () => ({ ok: true }))} />}
        {data.can_edit && (
          <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
            <Button variant="secondary" className={tap} onClick={() => setEditing(!editing)}>{t('edit.edit')}</Button>
            {!item.retired && <Button variant="secondary" className={tap} disabled={busy} onClick={() => run(() => api.publish(item.id, !item.published), item.published ? t('edit.unpublished') : t('edit.published'))}>{item.published ? t('edit.unpublish') : t('edit.publish')}</Button>}
            <Button variant="secondary" className={tap} disabled={busy} onClick={() => run(() => api.retire(item.id, !item.retired), item.retired ? t('edit.restored') : t('edit.retired'))}>{item.retired ? t('edit.restore') : t('edit.retire')}</Button>
          </div>
        )}
        {editing && <Editor item={item} busy={busy} onSave={async (d) => { const ok = await run(() => api.edit(item.id, d), t('edit.saved')); if (ok) setEditing(false); return ok; }} />}
      </Card>
    </li>
  );
}

function Comments({ item, api, onChange }: { item: Item; api: ChangelogApi; onChange: () => void }) {
  const { t } = useT(NS);
  const id = useId();
  const [list, setList] = useState<Comment[] | null | undefined>(undefined);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => setList(await api.comments(item.id)), [api, item.id]);
  useEffect(() => { void load(); }, [load]);
  const go = async (run: () => Promise<{ ok: boolean; message?: string }>, done?: string) => {
    setBusy(true);
    const r = await run();
    setMsg(r.ok ? (done ?? null) : (r.message || t('failed')));
    if (r.ok) { await load(); onChange(); }
    setBusy(false);
    return r.ok;
  };
  return (
    <section aria-label={t('comments.heading')} className="mt-4 border-t border-line pt-4">
      {list === undefined && <Skeleton className="h-16" />}
      {list === null && <p className="text-sm">{t('comments.failed')}</p>}
      {list && list.length === 0 && <p className="text-sm text-muted">{t('comments.none')}</p>}
      {list && list.length > 0 && (
        <ul className="space-y-3">
          {list.map((c) => (
            <li key={c.id} className={`border-l-2 pl-3 ${c.team ? 'border-tungsten bg-tungsten-soft py-2' : 'border-line'}`}>
              <p className="text-xs text-muted">
                <span className="text-text">{c.name}</span>
                {c.team && <span className="ml-2 font-semibold text-tungsten">{t('comments.team')}</span>}
              </p>
              <p className="mt-1 whitespace-pre-line text-sm">{c.body}</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {c.reported && <span className="text-xs text-muted">{t('comments.reported')}</span>}
                {c.can_report && <Button variant="secondary" className={tap} disabled={busy} onClick={() => go(() => api.reportBug(c.id), t('comments.reportedDone'))}><Icon name="warning" className="size-4" /> {t('comments.report')}</Button>}
                {c.can_delete && <Button variant="secondary" className={tap} disabled={busy} onClick={() => go(() => api.deleteComment(c.id))}>{t('comments.delete')}</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <form className="mt-3" onSubmit={async (e) => { e.preventDefault(); if (await go(() => api.comment(item.id, text))) setText(''); }}>
        <label htmlFor={`${id}-c`} className={label}>{t('comments.add')}</label>
        <textarea id={`${id}-c`} className={input} rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" className={`${tap} mt-2`} disabled={busy || !text.trim()}>{t('comments.post')}</Button>
      </form>
      {msg && <p role="status" className="mt-2 text-sm">{msg}</p>}
    </section>
  );
}

/** The Super Admin's form for a new item (no item) or for changing one. */
function Editor({ item, onSave, busy }: { item?: Item; onSave: (d: Draft) => Promise<boolean>; busy: boolean }) {
  const { t } = useT(NS);
  const id = useId();
  const [kind, setKind] = useState<Kind>(item?.kind ?? 'fix');
  const [title, setTitle] = useState(item?.title ?? '');
  const [body, setBody] = useState(item?.body ?? '');
  const [shipped, setShipped] = useState(item?.shipped_on ?? new Date().toISOString().slice(0, 10));
  const [links, setLinks] = useState(linksText(item?.links));
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseLinks(links);
    if (!parsed) { setError(t('edit.badLinks')); return; }
    setError(null);
    if (await onSave({ kind, title, body, shipped_on: shipped, links: parsed }) && !item) { setTitle(''); setBody(''); setLinks(''); }
  };
  return (
    <Card as="section" aria-labelledby={`${id}-h`} className={item ? 'mt-4 p-4' : 'mb-6 p-5'}>
      <h2 id={`${id}-h`} className={item ? 'text-sm font-semibold' : 'font-display text-xl'}>{item ? t('edit.editHeading') : t('edit.newHeading')}</h2>
      <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={submit}>
        <div>
          <label htmlFor={`${id}-k`} className={label}>{t('edit.kind')}</label>
          <select id={`${id}-k`} className={`${input} ${tap}`} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            {KINDS.map((k) => <option key={k} value={k}>{t(`kind.${k}`)}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-d`} className={label}>{t('edit.shipped')}</label>
          <input id={`${id}-d`} type="date" className={`${input} ${tap}`} value={shipped} onChange={(e) => setShipped(e.target.value)} required />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor={`${id}-t`} className={label}>{t('edit.title')}</label>
          <input id={`${id}-t`} className={`${input} ${tap}`} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} required />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor={`${id}-b`} className={label}>{t('edit.body')}</label>
          <textarea id={`${id}-b`} className={input} rows={3} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor={`${id}-l`} className={label}>{t('edit.links')}</label>
          <textarea id={`${id}-l`} className={`${input} font-mono`} rows={2} value={links} onChange={(e) => setLinks(e.target.value)} placeholder="bug 00000000-0000-4000-8000-000000000000" aria-describedby={`${id}-lh`} />
          <p id={`${id}-lh`} className="mt-1 text-xs text-muted">{t('edit.linksHint')}</p>
        </div>
        {error && <p role="alert" className="text-sm text-danger sm:col-span-2">{error}</p>}
        <div className="sm:col-span-2"><Button type="submit" className={tap} disabled={busy}>{item ? t('edit.save') : t('edit.add')}</Button></div>
      </form>
    </Card>
  );
}
