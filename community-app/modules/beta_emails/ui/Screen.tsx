import { useEffect, useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, PageHeader, fmtDateTime, isSuperAdmin, moduleNamespace, useT, useViewer } from '@/core/public';
import { pilotEmailsApi, type EmailView, type Field, type FieldKey, type PilotEmailsApi, type Words } from '../client/api';

const NS = moduleNamespace('beta_emails');
const inputClass = 'w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm';

/**
 * Admin › Pilot emails (/admin/beta-emails): every pilot email as a draft the Super Admin reads, edits and approves.
 * Saving and approving words send nothing. The one send button is email 7's, in its Send panel (only while beta_email_send
 * is on), and it asks once more before anything is queued.
 * Each email's preview is drawn by the data service in the real layout, with made-up numbers and every link turned off,
 * inside a sandboxed frame (no scripts, no same-origin, no forms). Not found for anyone but the Super Admin.
 */
export default function Screen({ api = pilotEmailsApi }: { api?: PilotEmailsApi }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const allowed = isSuperAdmin(viewer);
  const [open, setOpen] = useState<string | null>(null);
  const list = useQuery({ queryKey: ['beta-emails'], queryFn: () => api.list(), enabled: allowed });
  if (!allowed) return <PageHeader title={t('notFound')} />;
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <PageHeader title={t('screen.title')}>
        <p className="text-sm text-muted">{t('screen.intro')}</p>
        <p className="text-sm font-medium" data-testid="nothing-sends">{t('screen.nothingSends')}</p>
      </PageHeader>
      {list.isLoading ? <p role="status" className="text-sm text-muted">{t('loading')}</p>
        : !list.data ? <p role="alert" className="text-sm text-danger">{t('loadFailed')}</p>
        : list.data.groups.map((g) => (
          <section key={g.id} aria-labelledby={`group-${g.id}`} className="flex flex-col gap-2">
            <h2 id={`group-${g.id}`} className="label-caps text-tungsten">{t(`group.${g.id}`)}</h2>
            <ul className="flex flex-col divide-y divide-line border border-line">
              {list.data!.emails.filter((m) => m.group === g.id).map((m) => (
                <li key={m.id} className="flex min-w-0 flex-col gap-2 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-col">
                      <span className="font-medium">{m.id} · {m.name}</span>
                      <span className="text-xs text-muted">{m.when} · {m.who}{m.sentBy === 'website' ? ` · ${t('sentByWebsite')}` : ''}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className={m.status === 'approved' ? 'text-sm text-tungsten' : 'text-sm text-muted'} data-testid={`status-${m.id}`}>
                        {t(`status.${m.status}`, { approved: m.approvedVersion ?? 0, draft: m.draftVersion ?? 0 })}
                      </span>
                      <Button type="button" variant="secondary" aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}>
                        {open === m.id ? t('close') : t('open')}
                      </Button>
                    </span>
                  </div>
                  {open === m.id && <EmailPanel api={api} id={m.id} />}
                </li>
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}

const copy = (w: Words): Words => ({ subject: w.subject, blocks: { ...w.blocks } });
const valueOf = (w: Words, k: FieldKey) => (k === 'subject' ? w.subject : w.blocks[k] ?? '');
const put = (w: Words, k: FieldKey, v: string): Words => (k === 'subject' ? { ...w, subject: v } : { ...w, blocks: { ...w.blocks, [k]: v } });
const same = (a: Words, b: Words) => a.subject.trim() === b.subject.trim() && (['heading', 'greeting', 'body', 'button', 'small'] as const).every((k) => (a.blocks[k] ?? '').trim() === (b.blocks[k] ?? '').trim());

function EmailPanel({ api, id }: { api: PilotEmailsApi; id: string }) {
  const { t } = useT(NS);
  const qc = useQueryClient();
  const view = useQuery({ queryKey: ['beta-email', id], queryFn: () => api.email(id) });
  const [shown, setShown] = useState<string>('');
  const [words, setWords] = useState<Words | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);
  const v = view.data;
  // The words to edit start from the draft waiting, else the approved words, else the proposed ones.
  useEffect(() => { if (v && !words) setWords(copy(v.draft ?? v.approved ?? v.proposed)); }, [v, words]);
  // The preview shows the draft waiting, else the approved words, else the proposed ones.
  const which = shown || (v?.draft?.id ?? (v?.approved?.id ?? 'proposed'));
  const preview = useQuery({ queryKey: ['beta-email-preview', id, which], queryFn: () => api.preview(id, which), enabled: Boolean(v) });
  if (view.isLoading || (v && !words)) return <p role="status" className="text-sm text-muted">{t('loading')}</p>;
  if (!v || !words) return <p role="alert" className="text-sm text-danger">{t('loadFailed')}</p>;

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['beta-emails'] });
    await qc.invalidateQueries({ queryKey: ['beta-email', id] });
    await qc.invalidateQueries({ queryKey: ['beta-email-preview', id] });
  };
  const base = v.draft ?? v.approved ?? v.proposed;
  const unchanged = same(words, base) && Boolean(v.draft);
  const act = async (fn: () => Promise<{ ok: boolean; errors?: string[] }>, message: string, after?: () => void) => {
    setBusy(true); setErrors([]); setDone(null);
    const r = await fn();
    setBusy(false);
    if (!r.ok) { setErrors(r.errors ?? []); return; }
    after?.();
    setShown('');
    await refresh();
    setDone(message);
  };
  const approveId = v.draft?.id ?? (v.approved ? null : 'proposed');

  return (
    <div className="flex min-w-0 flex-col gap-4 border-t border-line pt-3" data-testid={`panel-${id}`}>
      <p className="text-sm text-muted">{t(`status.${v.status}`, { approved: v.approved?.version ?? 0, draft: v.draft?.version ?? 0 })}</p>
      {v.missingLinks.length > 0 && <p className="text-sm text-danger">{t('missingLinks')}</p>}
      {done && <p role="status" className="text-sm text-tungsten">{done}</p>}
      <div className="flex flex-col gap-2">
        <h3 className="label-caps text-tungsten">{t('preview.title')}</h3>
        <p className="text-xs text-muted">{t('preview.note')}</p>
        {preview.isLoading ? <p role="status" className="text-sm text-muted">{t('loading')}</p>
          : !preview.data ? <p role="alert" className="text-sm text-danger">{t('preview.failed')}</p>
          : (
            <>
              <p className="break-words text-sm"><span className="text-muted">{t('subject')}: </span><span className="font-medium">{preview.data.subject}</span></p>
              <iframe title={t('preview.frame', { email: v.name })} sandbox="" referrerPolicy="no-referrer" srcDoc={preview.data.html}
                className="h-[70vh] w-full max-w-full rounded-xl border border-line bg-ink" />
              <details className="text-sm">
                <summary className="cursor-pointer text-tungsten">{t('preview.plainText')}</summary>
                <pre className="mt-2 whitespace-pre-wrap break-words rounded-lg border border-line bg-surface-2 p-3 text-xs">{preview.data.text}</pre>
              </details>
            </>
          )}
      </div>
      {approveId && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" disabled={busy} onClick={() => void act(() => api.approve(id, approveId), t('approved'))}>
            {approveId === 'proposed' ? t('approveProposed') : t('approveDraft', { version: v.draft?.version ?? 0 })}
          </Button>
          <span className="text-sm text-muted">{t('approveNote')}</span>
        </div>
      )}
      <SendPanel api={api} id={id} />
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (!unchanged) void act(() => api.save(id, words), t('saved')); }}>
        <h3 className="label-caps text-tungsten">{t('edit.title')}</h3>
        <p className="text-xs text-muted">{t('edit.locked')}</p>
        {v.fields.map((f) => <WordField key={f.key} field={f} value={valueOf(words, f.key)} onChange={(x) => setWords(put(words, f.key, x))} />)}
        {errors.length > 0 && <ul role="alert" className="text-sm text-danger">{errors.map((x, i) => <li key={i}>{x}</li>)}</ul>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="secondary" disabled={busy || unchanged}>{t('edit.save')}</Button>
          <span className="text-sm text-muted">{unchanged ? t('edit.noChanges') : t('edit.saveNote')}</span>
        </div>
      </form>
      <History view={v} busy={busy} onShow={setShown}
        onRestore={(versionId) => void act(() => api.restore(id, versionId), t('restored'), () => setWords(null))} />
    </div>
  );
}

/**
 * Sending (email 7 only, while beta_email_send is on): how many Founding Members it goes to, how the emails already
 * queued stand, and a Send button that asks once more before anything is queued. Hidden while sending is off.
 */
function SendPanel({ api, id }: { api: PilotEmailsApi; id: string }) {
  const { t } = useT(NS);
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['beta-email-send', id], queryFn: () => api.sendStatus(id), enabled: id === '7' });
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);
  const s = status.data;
  if (id !== '7' || !s) return null;
  const press = async () => {
    if (!s.approved) return;
    setBusy(true); setErrors([]); setDone(null);
    const r = await api.send(id, s.approved.id, s.people);
    setBusy(false); setAsking(false);
    if (r.ok) setDone(t('send.done', { count: r.queued }));
    else setErrors(r.errors);
    await qc.invalidateQueries({ queryKey: ['beta-email-send', id] });
  };
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-xl border border-line p-3" data-testid="send-panel" aria-label={t('send.title')}>
      <h3 className="label-caps text-tungsten">{t('send.title')}</h3>
      <p className="text-sm">{t('send.who', { count: s.foundingMembers })}</p>
      <p className="text-sm text-muted" data-testid="send-counts">{t('send.counts', { waiting: s.counts.queued, sent: s.counts.sent, notSent: s.counts.failed + s.counts.cancelled })}</p>
      {(s.optedOut > 0 || s.otherLeftOut > 0) && <p className="text-sm text-muted" data-testid="send-left-out">{t('send.leftOut', { optedOut: s.optedOut, other: s.otherLeftOut })}</p>}
      {!s.approved && <p className="text-sm text-danger">{t('send.approveFirst')}</p>}
      {!s.unsubscribeReady && <p className="text-sm text-danger">{t('send.noUnsubscribe')}</p>}
      {s.missingLinks.length > 0 && <p className="text-sm text-danger">{t('missingLinks')}</p>}
      {s.approved && s.people === 0 && <p className="text-sm text-muted">{t('send.nobodyLeft')}</p>}
      {done && <p role="status" className="text-sm text-tungsten">{done}</p>}
      {errors.length > 0 && <ul role="alert" className="text-sm text-danger">{errors.map((x, i) => <li key={i}>{x}</li>)}</ul>}
      {s.ready && s.approved && !asking && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" disabled={busy} onClick={() => setAsking(true)}>{t('send.button', { count: s.people })}</Button>
          <span className="text-sm text-muted">{t('send.note')}</span>
        </div>
      )}
      {s.ready && s.approved && asking && (
        <div className="flex flex-col gap-2" role="group" aria-label={t('send.confirmLabel')}>
          <p className="text-sm font-medium">{t('send.confirm', { count: s.people, version: s.approved.version })}</p>
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="danger" disabled={busy} onClick={() => void press()}>{t('send.yes')}</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setAsking(false)}>{t('send.cancel')}</Button>
          </div>
        </div>
      )}
    </section>
  );
}

function WordField({ field, value, onChange }: { field: Field; value: string; onChange: (v: string) => void }) {
  const { t } = useT(NS);
  const id = useId();
  const length = [...value.trim()].length;
  const common = { id, value, className: inputClass, 'aria-describedby': `${id}-help`,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value) };
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">{t(`field.${field.key}`)}</label>
      {field.multiline ? <textarea rows={field.key === 'body' ? 10 : 3} {...common} /> : <input type="text" {...common} />}
      <span id={`${id}-help`} className={length > field.max ? 'text-xs text-danger' : 'text-xs text-muted'}>
        {field.allowed.length ? <>{t('edit.canUse')} {field.allowed.map((p) => <code key={p} className="mr-1 rounded bg-surface-2 px-1">{`{{${p}}}`}</code>)} · </> : null}
        {t('edit.count', { used: length, max: field.max })}
      </span>
    </div>
  );
}

function History({ view, busy, onShow, onRestore }: { view: EmailView; busy: boolean; onShow: (id: string) => void; onRestore: (id: string) => void }) {
  const { t } = useT(NS);
  return (
    <section className="flex flex-col gap-2 border-t border-line pt-3">
      <h3 className="label-caps text-tungsten">{t('history.title')}</h3>
      <ol className="flex flex-col divide-y divide-line text-sm" data-testid="history">
        {view.versions.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="flex flex-col">
              <span className="font-medium">{t('history.version', { version: x.version })} · {t(`history.${x.approved ? 'approved' : x.status === 'draft' ? 'draft' : 'earlier'}`)}</span>
              <span className="text-xs text-muted">{t('history.savedBy', { name: x.createdBy ?? t('history.someone'), at: fmtDateTime(x.createdAt) })}</span>
              {x.approvedAt && <span className="text-xs text-muted">{t('history.approvedBy', { name: x.approvedBy ?? t('history.someone'), at: fmtDateTime(x.approvedAt) })}</span>}
            </span>
            <span className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => onShow(x.id)}>{t('history.show')}</Button>
              {!x.approved && x.id !== view.draft?.id && <Button type="button" variant="secondary" disabled={busy} onClick={() => onRestore(x.id)}>{t('history.restore')}</Button>}
            </span>
          </li>
        ))}
        <li className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="flex flex-col">
            <span className="font-medium">{t('history.proposed')}</span>
            <span className="text-xs text-muted">{t('history.proposedNote')}</span>
          </span>
          <span className="flex gap-2">
            <Button type="button" variant="ghost" onClick={() => onShow('proposed')}>{t('history.show')}</Button>
            {view.versions.length > 0 && <Button type="button" variant="secondary" disabled={busy} onClick={() => onRestore('proposed')}>{t('history.restore')}</Button>}
          </span>
        </li>
      </ol>
    </section>
  );
}
