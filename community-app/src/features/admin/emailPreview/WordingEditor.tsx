import { useEffect, useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useViewer } from '@/core/auth/useViewer';
import {
  approveOnboardingEmailWording, onboardingEmailPreview, onboardingEmailWording, restoreOnboardingEmailWording, saveOnboardingEmailWording,
  sameWording, validateWording, type Wording, type WordingField, type WordingKey, type WordingProblem, type WordingView,
} from '@/core/onboardingSignups';
import { timeWithZone } from '@/core/onboardingSignups/format';
import { useT } from '@/core/i18n';
import { Button, ErrorList, Notice, inputClass, fieldLabelClass } from '@/design-system';

/**
 * The wording editor (EMAILSEND-002), from the email's Preview tab. The Super Admin changes only the subject and the text
 * blocks; the layout, join link, signature, footer, unsubscribe line and address stay as they are. Save draft makes a new
 * version and changes nothing that is sent. "Approve and use" comes only after a side-by-side Before / After of the draft,
 * and only then do sends use it. Every version stays, with who saved and approved it and when, and any of them (or the
 * built-in words) can be restored as a new draft. The data service checks the words again on every save and approval.
 */
export function WordingEditor({ email, signup, onClose }: { email: string; signup: string; onClose: () => void }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const { data: view, isLoading } = useQuery({
    queryKey: ['onboarding-email-wording', email],
    queryFn: () => onboardingEmailWording(viewer, email),
  });
  const [words, setWords] = useState<Wording | null>(null);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);

  // The words to edit start from the draft waiting, else from the live words.
  useEffect(() => {
    if (view && !words) setWords(copy(view.draft ?? view.live));
  }, [view, words]);

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['onboarding-email-wording', email] });
    await qc.invalidateQueries({ queryKey: ['onboarding-email-preview'] });
  };

  if (isLoading || (view && !words)) return <p role="status" className="text-sm text-muted">{t('InvitationCard.wording.loading')}</p>;
  if (!view || !words) return <p role="alert" className="text-sm text-danger">{t('InvitationCard.wording.loadFailed')}</p>;

  const problems = validateWording(email, words);
  const base = view.draft ?? view.live;
  const unchanged = sameWording(words, base);

  const save = async () => {
    setBusy(true); setErrors([]); setDone(null);
    const r = await saveOnboardingEmailWording(viewer, email, words);
    setBusy(false);
    if (!r.ok) { setErrors(r.errors); return; }
    await refresh();
    setReviewId(r.value.id);
  };
  const approve = async (id: string, version: number) => {
    setBusy(true); setErrors([]);
    const r = await approveOnboardingEmailWording(viewer, email, id);
    setBusy(false);
    if (!r.ok) { setErrors(r.errors); return; }
    setReviewId(null);
    await refresh();
    setDone(t('InvitationCard.wording.approved', { version }));
  };
  const restore = async (versionId: string, version: number) => {
    setBusy(true); setErrors([]); setDone(null);
    const r = await restoreOnboardingEmailWording(viewer, email, versionId);
    setBusy(false);
    if (!r.ok) { setErrors(r.errors); return; }
    setWords(copy(r.value));
    await refresh();
    setDone(version === 0 ? t('InvitationCard.wording.restoredBuiltIn', { draft: r.value.version }) : t('InvitationCard.wording.restored', { version, draft: r.value.version }));
  };

  if (reviewId && view.draft?.id === reviewId) {
    return <Review email={email} signup={signup} view={view} busy={busy} errors={errors}
      onApprove={() => approve(reviewId, view.draft?.version ?? 0)} onBack={() => setReviewId(null)} />;
  }

  return (
    <section aria-labelledby="wording-title" className="flex flex-col gap-5 border border-line p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="wording-title" className="font-display text-2xl">{t('InvitationCard.wording.title')}</h2>
          <p className="text-sm text-muted">{t('InvitationCard.wording.intro')}</p>
        </div>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>{t('InvitationCard.wording.close')}</Button>
      </header>
      <p className="text-sm text-muted" data-testid="wording-locked">{t('InvitationCard.wording.locked')}</p>
      {done && <Notice tone="success">{done}</Notice>}
      {view.draft && (
        <Notice>
          <span className="flex flex-wrap items-center gap-3">
            {t('InvitationCard.wording.draftWaiting', { version: view.draft.version })}
            <Button type="button" size="sm" variant="secondary" onClick={() => { setWords(copy(view.draft!)); setReviewId(view.draft!.id); }}>
              {t('InvitationCard.wording.reviewDraft')}
            </Button>
          </span>
        </Notice>
      )}
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (!problems.length && !unchanged) void save(); }}>
        {view.fields.map((f) => (
          <WordField key={f.key} field={f} value={valueOf(words, f.key)} problems={problems.filter((p) => p.field === f.key)}
            onChange={(v) => setWords(put(words, f.key, v))} />
        ))}
        <ErrorList errors={errors} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy || problems.length > 0 || unchanged}>{t('InvitationCard.wording.saveDraft')}</Button>
          <span className="text-sm text-muted">{problems.length ? t('InvitationCard.wording.fixFirst') : unchanged ? t('InvitationCard.wording.noChanges') : t('InvitationCard.wording.saveNote')}</span>
        </div>
      </form>
      <History view={view} busy={busy} onRestore={restore} />
    </section>
  );
}

const copy = (w: Wording): Wording => ({ subject: w.subject, blocks: { ...w.blocks } });
const valueOf = (w: Wording, key: WordingKey) => (key === 'subject' ? w.subject : w.blocks[key] ?? '');
const put = (w: Wording, key: WordingKey, v: string): Wording => (key === 'subject' ? { ...w, subject: v } : { ...w, blocks: { ...w.blocks, [key]: v } });

function WordField({ field, value, problems, onChange }: { field: WordingField; value: string; problems: WordingProblem[]; onChange: (v: string) => void }) {
  const { t } = useT('admin');
  const id = useId();
  const length = [...value.trim()].length;
  const describedBy = `${id}-help ${id}-count${problems.length ? ` ${id}-problems` : ''}`;
  const common = {
    id, value, 'aria-invalid': problems.length > 0, 'aria-describedby': describedBy, className: inputClass,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value),
  };
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className={fieldLabelClass}>{t(`InvitationCard.wording.field.${field.key}`)}</label>
      {field.multiline ? <textarea rows={field.key === 'body' ? 6 : 3} {...common} /> : <input type="text" {...common} />}
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-muted">
        <span id={`${id}-help`}>
          {field.allowed.length ? <>{t('InvitationCard.wording.canUse')} {field.allowed.map((p) => <code key={p} className="mr-1 rounded bg-surface-2 px-1">{`{{${p}}}`}</code>)}</> : t('InvitationCard.wording.noPlaceholders')}
          {field.key === 'heading' && <> · {t('InvitationCard.wording.goldHint')}</>}
          {field.required.length > 0 && <> · {t('InvitationCard.wording.mustKeep')} {field.required.map((p) => <code key={p} className="mr-1 rounded bg-surface-2 px-1">{`{{${p}}}`}</code>)}</>}
        </span>
        <span id={`${id}-count`} className={length > field.max ? 'text-danger' : undefined}>{t('InvitationCard.wording.count', { used: length, max: field.max })}</span>
      </div>
      {problems.length > 0 && (
        <ul id={`${id}-problems`} className="text-sm text-danger">
          {problems.map((p, i) => <li key={i}>{t(`InvitationCard.wording.problem.${p.code}`, { placeholder: `{{${p.placeholder ?? ''}}}`, max: p.max ?? field.max })}</li>)}
        </ul>
      )}
    </div>
  );
}

function Review({ email, signup, view, busy, errors, onApprove, onBack }: {
  email: string; signup: string; view: WordingView; busy: boolean; errors: string[]; onApprove: () => void; onBack: () => void;
}) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const draft = view.draft!;
  const before = useQuery({ queryKey: ['onboarding-email-preview', signup, email, 'live'], queryFn: () => onboardingEmailPreview(viewer, signup, email) });
  const after = useQuery({ queryKey: ['onboarding-email-preview', signup, email, draft.id], queryFn: () => onboardingEmailPreview(viewer, signup, email, draft.id ?? undefined) });
  const side = (label: string, q: typeof before, testId: string) => (
    <div className="flex min-w-0 flex-1 flex-col gap-2" data-testid={testId}>
      <h3 className="label-caps text-tungsten">{label}</h3>
      {q.isLoading ? <p role="status" className="text-sm text-muted">{t('InvitationCard.send.previewLoading')}</p>
        : !q.data ? <p role="alert" className="text-sm text-danger">{t('InvitationCard.send.previewFailed')}</p>
        : (
          <>
            <p className="break-words text-sm"><span className="text-muted">{t('InvitationCard.send.subject')}: </span><span className="font-medium">{q.data.subject}</span></p>
            <iframe title={label} sandbox="" referrerPolicy="no-referrer" srcDoc={q.data.html} className="h-[60vh] w-full rounded-xl border border-line bg-ink" />
          </>
        )}
    </div>
  );
  return (
    <section aria-labelledby="review-title" className="flex flex-col gap-4 border border-line p-4 sm:p-5">
      <header className="flex flex-col gap-1">
        <h2 id="review-title" className="font-display text-2xl">{t('InvitationCard.wording.reviewTitle', { version: draft.version })}</h2>
        <p className="text-sm text-muted">{t('InvitationCard.wording.reviewNote', { live: view.live.version })}</p>
      </header>
      <div className="flex flex-col gap-4 lg:flex-row">
        {side(view.live.version ? t('InvitationCard.wording.before', { version: view.live.version }) : t('InvitationCard.wording.beforeBuiltIn'), before, 'review-before')}
        {side(t('InvitationCard.wording.after', { version: draft.version }), after, 'review-after')}
      </div>
      <ErrorList errors={errors} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={busy || !after.data} onClick={onApprove}>{t('InvitationCard.wording.approve')}</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={onBack}>{t('InvitationCard.wording.backToEdit')}</Button>
        <span className="text-sm text-muted">{t('InvitationCard.wording.approveNote')}</span>
      </div>
    </section>
  );
}

function History({ view, busy, onRestore }: { view: WordingView; busy: boolean; onRestore: (id: string, version: number) => void }) {
  const { t } = useT('admin');
  return (
    <section aria-labelledby="history-title" className="flex flex-col gap-2 border-t border-line pt-4">
      <h3 id="history-title" className="label-caps text-tungsten">{t('InvitationCard.wording.history')}</h3>
      <ol className="flex flex-col divide-y divide-line text-sm" data-testid="wording-history">
        {view.versions.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className="flex flex-col">
              <span className="font-medium">
                {t('InvitationCard.wording.version', { version: v.version })}
                {' · '}
                <span className={v.live ? 'text-tungsten' : 'text-muted'}>{t(`InvitationCard.wording.status.${v.live ? 'live' : v.status === 'draft' ? 'draft' : 'earlier'}`)}</span>
                {v.restoredFrom !== null && <span className="text-muted"> · {v.restoredFrom === 0 ? t('InvitationCard.wording.fromBuiltIn') : t('InvitationCard.wording.fromVersion', { version: v.restoredFrom })}</span>}
              </span>
              <span className="text-xs text-muted">{t('InvitationCard.wording.savedBy', { name: v.createdBy ?? t('InvitationCard.wording.someone'), at: timeWithZone(v.createdAt) })}</span>
              {v.approvedAt && <span className="text-xs text-muted">{t('InvitationCard.wording.approvedBy', { name: v.approvedBy ?? t('InvitationCard.wording.someone'), at: timeWithZone(v.approvedAt) })}</span>}
            </span>
            {!v.live && (
              <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => onRestore(v.id, v.version)}
                aria-label={t('InvitationCard.wording.restoreLabel', { version: v.version })}>{t('InvitationCard.wording.restore')}</Button>
            )}
          </li>
        ))}
        <li className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="flex flex-col">
            <span className="font-medium">{t('InvitationCard.wording.builtIn')}{view.live.version === 0 && <span className="text-tungsten"> · {t('InvitationCard.wording.status.live')}</span>}</span>
            <span className="text-xs text-muted">{t('InvitationCard.wording.builtInNote')}</span>
          </span>
          {view.live.version !== 0 && (
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => onRestore('built-in', 0)}
              aria-label={t('InvitationCard.wording.restoreBuiltInLabel')}>{t('InvitationCard.wording.restore')}</Button>
          )}
        </li>
      </ol>
    </section>
  );
}
