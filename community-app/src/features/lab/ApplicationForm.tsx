import { useId, useState } from 'react';
import { RichTextField } from '@/features/richtext';
import clsx from 'clsx';
import {
  LAB_INTERESTS, LAB_QUESTIONS_ARE_DRAFT, LONG_MAX, emptyLabAnswers, labQuestions, validateLabAnswers,
  type LabQuestion,
} from '@/core/lab/applicationSchema';
import type { LabAnswers } from '@/core/types';
import { Button, MockBadge } from '@/design-system';
import { t as translate, useT } from '@/core/i18n';
import { useViewer } from '@/core/auth/useViewer';
import { acceptancesFor, recordPolicyAcceptances } from '@/core/legal';
import { TermsConsent, termsRequired } from '@/features/legal/LegalLinks';

/** The Lab's interest options (stored in English, as written in applicationSchema.ts), in the language on screen. */
const INTEREST_KEYS: Record<string, string> = {
  Workshops: 'workshops', 'Monthly challenges': 'challenges', 'Rough Cuts screenings': 'roughCuts',
  'Collaborating on projects': 'collaborating', 'Member resources': 'resources',
};
export function interestLabel(option: string): string {
  const key = INTEREST_KEYS[option];
  return key ? translate(`lab:ApplicationForm.interests.${key}`, { defaultValue: option }) : option;
}

/** A field's problem from validateLabAnswers (core, English), in the language on screen. */
function errorText(field: keyof LabAnswers, message: string): string {
  if (/^Keep this under/.test(message)) return translate('lab:ApplicationForm.errors.tooLong', { max: LONG_MAX, defaultValue: message });
  const min = /at least (\d+)/.exec(message)?.[1];
  if (min) return translate(`lab:ApplicationForm.errors.tooShort.${field}`, { min, defaultValue: message });
  return translate(`lab:ApplicationForm.errors.${field}`, { defaultValue: message });
}

const inputClass = 'w-full border border-line bg-surface-2 px-3 py-3 text-sm leading-relaxed placeholder:text-muted focus:border-tungsten focus:outline-none aria-[invalid=true]:border-danger';

function Question({ q, answers, set, error, showErrors }: {
  q: LabQuestion;
  answers: LabAnswers;
  set: <K extends keyof LabAnswers>(key: K, v: LabAnswers[K]) => void;
  error?: string;
  showErrors: boolean;
}) {
  const { t } = useT('lab');
  const id = useId();
  const hintId = `${id}-hint`;
  const err = showErrors && error ? errorText(q.id, error) : undefined;
  const hint = q.hint ? t(`ApplicationForm.questions.${q.id}.hint`, { defaultValue: q.hint }) : undefined;
  const questionLabel = t(`ApplicationForm.questions.${q.id}.label`, { defaultValue: q.label });
  const describedBy = hint || err ? hintId : undefined;
  const label = (
    <>
      {questionLabel}
      {!q.required && <span className="ms-2 normal-case tracking-normal text-muted">{t('ApplicationForm.optional')}</span>}
    </>
  );
  const help = (hint || err) && <p id={hintId} className={err ? 'mt-1.5 text-xs text-danger' : 'mt-1.5 text-xs text-muted'}>{err ?? hint}</p>;

  switch (q.type) {
    case 'longText': {
      const value = answers[q.id] as string;
      return (
        <div>
          <label id={`${id}-label`} className="mb-2 block text-sm font-medium text-text">{label}</label>
          <RichTextField id={id} labelId={`${id}-label`} describedBy={describedBy} invalid={Boolean(err)} value={value} maxLength={LONG_MAX} onChange={(v) => set(q.id, v as never)} variant="compact" size="sm" minHeight="6rem" />
          {help}
        </div>
      );
    }
    case 'url':
      return (
        <div>
          <label htmlFor={id} className="mb-2 block text-sm font-medium text-text">{label}</label>
          <input id={id} type="url" inputMode="url" placeholder={'https://' /* i18n-ignore: the start of a web address */} aria-describedby={describedBy} aria-invalid={Boolean(err)} value={answers.workLink} onChange={(e) => set('workLink', e.target.value)} className={inputClass} />
          {help}
        </div>
      );
    case 'choices':
      return (
        <fieldset aria-describedby={describedBy}>
          <legend className="mb-2 block text-sm font-medium text-text">{label}</legend>
          <div className="flex flex-wrap gap-2">
            {LAB_INTERESTS.map((option) => {
              const on = answers.interests.includes(option);
              return (
                <label key={option} className={clsx('cursor-pointer border px-3 py-2 text-sm transition', on ? 'border-projector bg-projector-soft text-projector' : 'border-line text-muted hover:border-projector/60 hover:text-text')}>
                  <input type="checkbox" className="sr-only" checked={on} onChange={() => set('interests', on ? answers.interests.filter((x) => x !== option) : [...answers.interests, option])} />
                  {interestLabel(option)}
                </label>
              );
            })}
          </div>
          {help}
        </fieldset>
      );
    case 'agreement':
      return (
        <div>
          <label className="flex cursor-pointer items-start gap-3 text-sm">
            <input type="checkbox" aria-describedby={describedBy} aria-invalid={Boolean(err)} checked={answers.agreement} onChange={(e) => set('agreement', e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-projector)]" />
            <span>{questionLabel}</span>
          </label>
          {help}
        </div>
      );
  }
}

/** The Indie Film Lab application form. Validation matches the mock API, which checks everything again. */
export function ApplicationForm({ initial, submitLabel, pending, serverErrors, onSubmit }: {
  initial?: LabAnswers;
  submitLabel: string;
  pending: boolean;
  serverErrors: string[];
  onSubmit: (answers: LabAnswers) => void;
}) {
  const { viewer } = useViewer();
  const [answers, setAnswers] = useState<LabAnswers>(() => initial ?? emptyLabAnswers());
  const [showErrors, setShowErrors] = useState(false);
  const errors = validateLabAnswers(answers);
  const set = <K extends keyof LabAnswers>(key: K, v: LabAnswers[K]) => setAnswers((a) => ({ ...a, [key]: v }));
  const { t } = useT('lab');
  // The Terms box (Legal policies module): every application, a resubmission included, asks again.
  const needsTerms = termsRequired();
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const termsMissing = needsTerms && !acceptedTerms;

  return (
    <form
      noValidate
      className="flex flex-col gap-7"
      onSubmit={(e) => {
        e.preventDefault();
        if (Object.keys(errors).length || termsMissing) {
          setShowErrors(true);
          if (termsMissing && !Object.keys(errors).length) requestAnimationFrame(() => document.getElementById('lab-accept-terms')?.focus());
          return;
        }
        if (needsTerms) void recordPolicyAcceptances(viewer, acceptancesFor('lab_application'));
        onSubmit(answers);
      }}
    >
      {LAB_QUESTIONS_ARE_DRAFT && (
        <div className="flex flex-wrap items-center gap-3 border border-dashed border-projector/40 px-4 py-3 text-sm text-text/80">
          <MockBadge>{t('ApplicationForm.draftBadge')}</MockBadge>
          <span className="min-w-0 break-words">{t('ApplicationForm.draftNote')}</span>
        </div>
      )}
      {labQuestions.map((q) => <Question key={q.id} q={q} answers={answers} set={set} error={errors[q.id]} showErrors={showErrors} />)}
      {needsTerms && (
        <TermsConsent id="lab-accept-terms" checked={acceptedTerms} onChange={setAcceptedTerms}
          error={showErrors && termsMissing ? t('legal:Consent.required') : undefined} />
      )}
      {showErrors && Object.keys(errors).length > 0 && (
        <p role="alert" className="text-sm text-danger">{t('ApplicationForm.checkAnswers')}</p>
      )}
      {serverErrors.length > 0 && (
        <ul role="alert" className="list-disc ps-5 text-sm text-danger">{serverErrors.map((m) => <li key={m}>{m}</li>)}</ul>
      )}
      <div className="flex flex-col gap-3 border-t border-line pt-6 sm:flex-row sm:items-center">
        <Button type="submit" variant="lab" disabled={pending}>{pending ? t('ApplicationForm.sending') : submitLabel}</Button>
        <p className="text-xs text-muted">{t('ApplicationForm.readsEvery')}</p>
      </div>
    </form>
  );
}
