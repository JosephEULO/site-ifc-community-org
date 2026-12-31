/** The knowledge base: every answer with its page and its status. The owner approves, changes, retires or adds one. */
import { useEffect, useId, useRef, useState } from 'react';
import { Button, Card, Skeleton, moduleNamespace, useT } from '@/core/public';
import type { Answer, AnswerForm, Api } from '../client/api';

const EMPTY: AnswerForm = { topic: '', question: '', otherWords: [], answer: '', sourceLabel: '', sourceUrl: 'https://', isFix: false, status: 'draft' };

export function AnswersTab({ api }: { api: Api }) {
  const { t } = useT(moduleNamespace('support_guide'));
  const [data, setData] = useState<{ answers: Answer[]; aiReady: boolean } | null | undefined>(undefined);
  const [form, setForm] = useState<{ id?: number; x: AnswerForm } | null>(null);
  const [note, setNote] = useState('');
  const said = useRef<HTMLParagraphElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const open = (f: { id?: number; x: AnswerForm }) => { opener.current = document.activeElement as HTMLElement | null; setNote(''); setForm(f); };
  const close = () => { setForm(null); opener.current?.focus(); };
  const load = async () => setData(await api.answers());
  useEffect(() => { let on = true; void api.answers().then((d) => { if (on) setData(d); }); return () => { on = false; }; }, [api]);

  const setStatus = async (a: Answer, status: Answer['status']) => {
    const r = await api.save({ status }, a.id);
    setNote(r.ok ? t('answers.saved') : r.errors[0] ?? t('screen.failed'));
    said.current?.focus(); // the button that was pressed may be gone
    if (r.ok) await load();
  };
  if (data === undefined) return <Skeleton className="h-64" />;
  if (data === null) return <p role="alert">{t('screen.failed')}</p>;
  const drafts = data.answers.filter((a) => a.status === 'draft').length;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-text/85">{t('answers.count', { drafts, total: data.answers.length })} {t(data.aiReady ? 'answers.aiOn' : 'answers.aiOff')}</p>
        <Button type="button" onClick={() => open({ x: EMPTY })}>{t('answers.add')}</Button>
      </div>
      <p ref={said} role="status" tabIndex={-1} className={note ? 'text-sm font-medium text-tungsten' : 'sr-only'}>{note}</p>
      {form && <AnswerEditor key={form.id ?? 'new'} start={form.x} id={form.id} api={api} onCancel={close} onDone={() => { close(); setNote(t('answers.saved')); void load(); }} />}
      <ul className="grid gap-4 lg:grid-cols-2">
        {data.answers.map((a) => (
          <li key={a.id}>
            <Card as="article" className="flex h-full flex-col gap-3 p-5">
              <p className="flex items-center justify-between gap-2 text-xs font-medium text-tungsten">{a.topic}<span className="rounded-full bg-surface-2 px-2 py-0.5 text-text">{t(`status.${a.status}`)}</span></p>
              <h2 className="as-written break-words font-display text-xl leading-tight">{a.question}</h2>
              <p className="as-written whitespace-pre-line break-words text-sm text-text/85">{a.answer}</p>
              <p className="text-sm text-text/80">{t('try.from')} <a className="font-medium text-tungsten" href={a.sourceUrl} target="_blank" rel="noopener noreferrer">{a.sourceLabel}</a></p>
              <div className="mt-auto flex flex-wrap gap-2 border-t border-line pt-3">
                {a.status !== 'approved' && <Button type="button" size="sm" aria-label={t('answers.approveLabel', { question: a.question })} onClick={() => void setStatus(a, 'approved')}>{t('answers.approve')}</Button>}
                <Button type="button" size="sm" variant="ghost" aria-label={t('answers.editLabel', { question: a.question })} onClick={() => open({ id: a.id, x: a })}>{t('answers.edit')}</Button>
                {a.status !== 'retired' && <Button type="button" size="sm" variant="ghost" aria-label={t('answers.retireLabel', { question: a.question })} onClick={() => void setStatus(a, 'retired')}>{t('answers.retire')}</Button>}
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AnswerEditor({ start, id, api, onDone, onCancel }: { start: AnswerForm; id?: number; api: Api; onDone: () => void; onCancel: () => void }) {
  const { t } = useT(moduleNamespace('support_guide'));
  const at = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  // The form opens above the answers, so the keyboard and the page go to it.
  useEffect(() => { heading.current?.focus(); }, []);
  const [x, setX] = useState<AnswerForm>({ topic: start.topic, question: start.question, otherWords: start.otherWords, answer: start.answer, sourceLabel: start.sourceLabel, sourceUrl: start.sourceUrl, isFix: start.isFix, status: start.status });
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const input = 'rounded-lg border border-line bg-surface px-3 py-2 font-normal text-text';
  const label = 'flex flex-col gap-1 text-sm font-medium';
  const save = async () => {
    setSaving(true);
    const r = await api.save({ ...x, otherWords: x.otherWords.map((w) => w.trim()).filter(Boolean) }, id);
    setSaving(false);
    if (r.ok) onDone(); else setErrors(r.errors);
  };
  return (
    <Card className="p-5">
      <form className="flex flex-col gap-4" aria-labelledby={`${at}h`} onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <h2 id={`${at}h`} ref={heading} tabIndex={-1} className="font-display text-2xl leading-tight">{t(id === undefined ? 'answers.add' : 'answers.editTitle')}</h2>
        <label className={label} htmlFor={`${at}q`}>{t('form.question')}<input id={`${at}q`} className={input} maxLength={200} value={x.question} onChange={(e) => setX({ ...x, question: e.target.value })} /></label>
        <label className={label} htmlFor={`${at}a`}>{t('form.answer')}<textarea id={`${at}a`} className={input} rows={5} maxLength={1200} value={x.answer} onChange={(e) => setX({ ...x, answer: e.target.value })} /></label>
        <label className={label} htmlFor={`${at}o`}>{t('form.otherWords')}<textarea id={`${at}o`} className={input} rows={3} value={x.otherWords.join('\n')} onChange={(e) => setX({ ...x, otherWords: e.target.value.split('\n') })} /></label>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className={label} htmlFor={`${at}t`}>{t('form.topic')}<input id={`${at}t`} className={input} maxLength={60} value={x.topic} onChange={(e) => setX({ ...x, topic: e.target.value })} /></label>
          <label className={label} htmlFor={`${at}l`}>{t('form.sourceLabel')}<input id={`${at}l`} className={input} maxLength={120} value={x.sourceLabel} onChange={(e) => setX({ ...x, sourceLabel: e.target.value })} /></label>
          <label className={label} htmlFor={`${at}u`}>{t('form.sourceUrl')}<input id={`${at}u`} type="url" className={input} maxLength={300} value={x.sourceUrl} onChange={(e) => setX({ ...x, sourceUrl: e.target.value })} /></label>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={x.isFix} onChange={(e) => setX({ ...x, isFix: e.target.checked })} />{t('form.isFix')}</label>
        {errors.length > 0 && <ul role="alert" className="text-sm text-danger">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        <div className="flex flex-wrap gap-2"><Button type="submit" disabled={saving}>{t('form.save')}</Button><Button type="button" variant="ghost" onClick={onCancel}>{t('form.cancel')}</Button></div>
      </form>
    </Card>
  );
}
