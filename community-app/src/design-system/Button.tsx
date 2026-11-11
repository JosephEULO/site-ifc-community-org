import clsx from 'clsx';
import { forwardRef } from 'react';
import { Link, type LinkProps } from 'react-router';

type Variant = 'primary' | 'secondary' | 'ghost' | 'lab';

const base = 'inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium transition duration-200 ease-[var(--ease-cine)] disabled:cursor-not-allowed disabled:opacity-50';
const variants: Record<Variant, string> = {
  primary: 'bg-tungsten text-ink hover:brightness-110 active:brightness-95',
  secondary: 'border border-line bg-surface-2 text-text hover:border-muted/60',
  ghost: 'text-muted hover:bg-surface-2 hover:text-text',
  lab: 'bg-projector text-ink hover:brightness-110',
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
