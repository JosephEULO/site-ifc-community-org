import clsx from 'clsx';
import { forwardRef, useId } from 'react';

/**
 * The text input look shared by every form. Invalid fields get a red border through aria-invalid. What is typed reads its
 * own way (unicode-bidi: plaintext): Arabic from the right, an email or web address from the left, on any page (LANG-015).
 */
export const inputClass = 'w-full border border-line bg-[var(--color-input)] px-3 py-3 text-sm text-text placeholder:text-muted focus:border-tungsten focus:outline-none aria-[invalid=true]:border-danger not-[select]:[unicode-bidi:plaintext]';

export const fieldLabelClass = 'mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted';

/** A label, the control, and one line under it: the error when there is one, otherwise the hint. */
export function Field({ label, hint, error, children }: { label: string; hint?: React.ReactNode; error?: string; children: (props: { id: string; labelId: string; describedBy?: string; invalid: boolean }) => React.ReactNode }) {
  const id = useId();
  const hintId = `${id}-hint`;
  const labelId = `${id}-label`;
  return (
    <div>
      <label id={labelId} htmlFor={id} className={fieldLabelClass}>{label}</label>
      {children({ id, labelId, describedBy: hint || error ? hintId : undefined, invalid: Boolean(error) })}
      {(error || hint) && <p id={hintId} className={error ? 'mt-1 text-xs text-danger' : 'mt-1 text-xs text-muted'}>{error ?? hint}</p>}
    </div>
  );
}

type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id'> & { label: string; hint?: React.ReactNode; error?: string };

/** A labelled text input with its hint or error. */
export const TextField = forwardRef<HTMLInputElement, InputProps>(({ label, hint, error, className, ...rest }, ref) => (
  <Field label={label} hint={hint} error={error}>
    {({ id, describedBy, invalid }) => (
      <input ref={ref} id={id} aria-describedby={describedBy} aria-invalid={invalid} className={clsx(inputClass, className)} {...rest} />
    )}
  </Field>
));
TextField.displayName = 'TextField';

/** Problems with what was sent, read out as soon as they appear. */
export function ErrorList({ errors, title, id, className }: { errors: string[]; title?: string; id?: string; className?: string }) {
  if (!errors.length) return null;
  return (
    <div id={id} role="alert" className={clsx('border border-danger/50 bg-danger/10 p-4 text-sm', className)}>
      {title && <p className="font-medium text-danger">{title}</p>}
      {errors.length === 1 && !title ? <p className="text-danger">{errors[0]}</p> : (
        <ul className={clsx('list-disc ps-5', title ? 'mt-2' : 'text-danger')}>{errors.map((e) => <li key={e}>{e}</li>)}</ul>
      )}
    </div>
  );
}

/** A calm message that something worked, or what happens next. Read out politely. */
export function Notice({ children, tone = 'info', className }: { children: React.ReactNode; tone?: 'info' | 'success'; className?: string }) {
  return (
    <div role="status" className={clsx('border p-4 text-sm', tone === 'success' ? 'border-success/40 bg-success/10' : 'border-tungsten/40 bg-tungsten-soft', className)}>
      {children}
    </div>
  );
}
