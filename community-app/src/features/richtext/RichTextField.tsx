import clsx from 'clsx';
import { lazy, Suspense } from 'react';

const RichTextEditor = lazy(() => import('./RichTextEditor'));

export interface RichTextFieldProps {
  /** The stored text (see core/richtext). */
  value: string;
  onChange: (value: string) => void;
  /** id of the visible label element (clicking it focuses the editor). */
  labelId?: string;
  /** Used when there is no visible label. */
  ariaLabel?: string;
  describedBy?: string;
  invalid?: boolean;
  placeholder?: string;
  /** Character limit, counting words only (not formatting). */
  maxLength?: number;
  /** "full": headings, numbered lists and quotes too. "compact": bold, italic, bullets, links. */
  variant?: 'full' | 'compact';
  /** Allow video and audio players from links. */
  embeds?: boolean;
  /** No border, for the post composer. */
  bare?: boolean;
  size?: 'sm' | 'md';
  minHeight?: string;
  id?: string;
  onFileRejected?: () => void;
}

/** A rich text field. The editor itself loads on first use; until then a quiet placeholder shows. */
export function RichTextField(props: RichTextFieldProps) {
  return (
    <Suspense fallback={<div aria-hidden className={clsx('animate-pulse', props.bare ? 'h-28' : 'h-28 border border-line bg-surface-2')} />}>
      <RichTextEditor {...props} />
    </Suspense>
  );
}

/**
 * For Radix dialogs that contain an editor: Escape should close an open @ list or link box,
 * not the whole dialog. Pass as the dialog content's onEscapeKeyDown.
 */
export function keepEscapeInEditor(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null;
  if (target?.closest?.('[data-captures-escape="true"]')) event.preventDefault();
}
