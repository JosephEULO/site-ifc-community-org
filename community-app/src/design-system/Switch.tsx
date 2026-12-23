import clsx from 'clsx';

/** An accessible on/off switch (role="switch"). */
export function Switch({ checked, onChange, label, disabled, describedBy }: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  describedBy?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition duration-200 disabled:opacity-50',
        checked ? 'border-tungsten bg-tungsten/90' : 'border-line bg-surface-2',
      )}
    >
      <span aria-hidden className={clsx('inline-block size-4 rounded-full transition-transform duration-200', checked ? 'translate-x-6 bg-ink rtl:-translate-x-6' : 'translate-x-1 bg-muted rtl:-translate-x-1')} />
    </button>
  );
}
