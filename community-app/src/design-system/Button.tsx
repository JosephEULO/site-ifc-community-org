import clsx from 'clsx';
import { forwardRef } from 'react';
import { Link, type LinkProps } from 'react-router';

type Variant = 'primary' | 'secondary' | 'ghost' | 'lab' | 'danger';

const base = 'label-caps inline-flex items-center justify-center gap-2 px-6 py-3.5 transition duration-200 ease-[var(--ease-cine)] disabled:cursor-not-allowed disabled:opacity-50';
const variants: Record<Variant, string> = {
  primary: 'bg-tungsten text-ink hover:brightness-110 active:brightness-95',
  secondary: 'border border-text/40 text-text hover:border-tungsten hover:text-tungsten',
  ghost: 'text-muted hover:text-tungsten',
  lab: 'bg-projector text-ink hover:brightness-110',
  /** For acts that can't be undone, such as deleting an account. */
  danger: 'border border-danger text-danger hover:bg-danger/10',
};

export const Button = forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }>(
  ({ variant = 'primary', className, ...props }, ref) => (
    <button ref={ref} className={clsx(base, variants[variant], className)} {...props} />
  ),
);
Button.displayName = 'Button';

export function ButtonLink({ variant = 'primary', className, ...props }: LinkProps & { variant?: Variant }) {
  return <Link className={clsx(base, variants[variant], className)} {...props} />;
}

/** A button-looking link to another site (the public site's sign-up, for one). */
export function ButtonAnchor({ variant = 'primary', className, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: Variant }) {
  return <a className={clsx(base, variants[variant], className)} {...props} />;
}
