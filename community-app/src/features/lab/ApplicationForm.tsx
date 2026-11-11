import { useId, useState } from 'react';
import clsx from 'clsx';
import {
  LAB_INTERESTS, LAB_QUESTIONS_ARE_DRAFT, LONG_MAX, emptyLabAnswers, labQuestions, validateLabAnswers,
  type LabQuestion,
} from '@/core/lab/applicationSchema';
import type { LabAnswers } from '@/core/types';
import { Button, MockBadge } from '@/design-system';

const inputClass = 'w-full border border-line bg-surface-2 px-3 py-3 text-sm leading-relaxed placeholder:text-muted/60 focus:border-tungsten focus:outline-none aria-[invalid=true]:border-danger';

function Question({ q, answers, set, error, showErrors }: {
  q: LabQuestion;
  answers: LabAnswers;
  set: <K extends keyof LabAnswers>(key: K, v: LabAnswers[K]) => void;
  error?: string;
  showErrors: boolean;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const err = showErrors ? error : undefined;
  const describedBy = q.hint || err ? hintId : undefined;
  const label = (
    <>
      {q.label}
      {!q.required && <span className="ml-2 normal-case tracking-normal text-muted/70">optional</span>}
    </>
  );
  const help = (q.hint || err) && <p id={hintId} className={err ? 'mt-1.5 text-xs text-danger' : 'mt-1.5 text-xs text-muted'}>{err ?? q.hint}</p>;

  switch (q.type) {
    case 'longText': {
      const value = answers[q.id] as string;
      return (
        <div>
          <label htmlFor={id} className="mb-2 block text-sm font-medium text-text">{label}</label>
          <textarea id={id} rows={5} aria-describedby={describedBy} aria-invalid={Boolean(err)} value={value} maxLength={LONG_MAX} onChange={(e) => set(q.id, e.target.value as never)} className={inputClass} />
          <div className="flex items-start justify-between gap-4">
            {help ?? <span />}
            <span className="mt-1.5 shrink-0 text-xs tabular-nums text-muted/70" aria-hidden>{value.trim().length}/{LONG_MAX}</span>
          </div>
        </div>
      );
    }
    case 'url':
      return (
        <div>
          <label htmlFor={id} className="mb-2 block text-sm font-medium text-text">{label}</label>
          <input id={id} type="url" inputMode="url" placeholder="https://" aria-describedby={describedBy} aria-invalid={Boolean(err)} value={answers.workLink} onChange={(e) => set('workLink', e.target.value)} className={inputClass} />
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
                  {option}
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
            <span>{q.label}</span>
          </label>
          {help}
        </div>
      );
  }
}

/** The Lab application form. Validation matches the mock API, which checks everything again. */
export function ApplicationForm({ initial, submitLabel, pending, serverErrors, onSubmit }: {
  initial?: LabAnswers;
  submitLabel: string;
  pending: boolean;
  serverErrors: string[];
  onSubmit: (answers: LabAnswers) => void;
}) {
  const [answers, setAnswers] = useState<LabAnswers>(() => initial ?? emptyLabAnswers());
  const [showErrors, setShowErrors] = useState(false);
  const errors = validateLabAnswers(answers);
  const set = <K extends keyof LabAnswers>(key: K, v: LabAnswers[K]) => setAnswers((a) => ({ ...a, [key]: v }));

  return (
    <form
      noValidate
      className="flex flex-col gap-7"
      onSubmit={(e) => {
        e.preventDefault();
        if (Object.keys(errors).length) {
          setShowErrors(true);
          return;
        }
        onSubmit(answers);
      }}
    >
      {LAB_QUESTIONS_ARE_DRAFT && (
        <div className="flex flex-wrap items-center gap-3 border border-dashed border-projector/40 px-4 py-3 text-sm text-text/80">
          <MockBadge>Draft questions</MockBadge>
          <span>These questions are placeholders until Joseph signs off on the final wording.</span>
        </div>
      )}
      {labQuestions.map((q) => <Question key={q.id} q={q} answers={answers} set={set} error={errors[q.id]} showErrors={showErrors} />)}
      {showErrors && Object.keys(errors).length > 0 && (
        <p role="alert" className="text-sm text-danger">Some answers need another look. They're marked above.</p>
      )}
      {serverErrors.length > 0 && (
        <ul role="alert" className="list-disc pl-5 text-sm text-danger">{serverErrors.map((m) => <li key={m}>{m}</li>)}</ul>
      )}
      <div className="flex flex-col gap-3 border-t border-line pt-6 sm:flex-row sm:items-center">
        <Button type="submit" variant="lab" disabled={pending}>{pending ? 'Sending…' : submitLabel}</Button>
        <p className="text-xs text-muted">Joseph reads every application. Sending it does not give you Lab access by itself.</p>
      </div>
    </form>
  );
}
