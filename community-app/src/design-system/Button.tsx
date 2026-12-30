import clsx from 'clsx';
import { forwardRef } from 'react';
import { Link, type LinkProps } from 'react-router';

type Variant = 'primary' | 'secondary' | 'ghost' | 'lab' | 'danger';
/**
 * Button heights (consistent phone and tablet layout, mobile_layout_v2): sm 36px for chips and inline actions, md 44px
 * (the default), lg 52px for the one main action on a phone. The class names only take effect while the switch is
 * on (styles.css, [data-m2]); off, every button keeps its current padding.
 */
export type ButtonSize = 'sm' | 'md' | 'lg';
export const BUTTON_SIZE: Record<ButtonSize, string> = { sm: 'ifc-btn-sm', md: 'ifc-btn-md', lg: 'ifc-btn-lg' };

const base = 'label-caps inline-flex items-center justify-center gap-2 px-6 py-3.5 transition duration-200 ease-[var(--ease-cine)] disabled:cursor-not-allowed disabled:opacity-50';
const variants: Record<Variant, string> = {
  primary: 'bg-tungsten text-ink hover:brightness-110 active:brightness-95',
  secondary: 'border border-text/40 text-text hover:border-tungsten hover:text-tungsten',
  ghost: 'text-muted hover:text-tungsten',
  lab: 'bg-projector text-ink hover:brightness-110',
  /** For acts that can't be undone, such as deleting an account. */
  danger: 'border border-danger text-danger hover:bg-danger/10',
};

/**
 * The sign-in page's platform buttons ("Continue with Google / Facebook / Apple"): a dark squared tile with a hairline
 * border that turns gold on hover. Shared so other choices of the same weight (the Send Feedback card's Bug / Idea /
 * Question) look the same. A chosen tile adds platformButtonSelectedClass.
 */
export const platformButtonClass = 'flex items-center justify-center gap-2 border border-line bg-surface-2 px-4 py-3 text-sm transition hover:border-tungsten disabled:opacity-60';
/** The same tile whose label may wrap (the "Continue with …" buttons, which can carry a "Coming soon" tag). */
export const platformButtonWrapClass = 'flex flex-wrap items-center justify-center gap-2 border border-line bg-surface-2 px-4 py-3 text-sm transition hover:border-tungsten disabled:opacity-60';
/** The chosen platform tile: a gold border and gold text (with aria-checked and a second marker, never colour alone). */
export const platformButtonSelectedClass = 'border-tungsten text-tungsten bg-tungsten-soft';

export const Button = forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: ButtonSize }>(
  ({ variant = 'primary', size = 'md', className, ...props }, ref) => (
    <button ref={ref} className={clsx(base, variants[variant], BUTTON_SIZE[size], className)} {...props} />
  ),
);
Button.displayName = 'Button';

export function ButtonLink({ variant = 'primary', size = 'md', className, ...props }: LinkProps & { variant?: Variant; size?: ButtonSize }) {
  return <Link className={clsx(base, variants[variant], BUTTON_SIZE[size], className)} {...props} />;
}

/** A button-looking link to another site (the public site's sign-up, for one). */
export function ButtonAnchor({ variant = 'primary', size = 'md', className, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: Variant; size?: ButtonSize }) {
  return <a className={clsx(base, variants[variant], BUTTON_SIZE[size], className)} {...props} />;
}
