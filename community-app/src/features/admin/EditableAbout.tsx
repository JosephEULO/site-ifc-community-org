/**
 * An About text, with an "Edit About" button for whoever may change the page (Joey, 2026-11-12).
 * Members see the text only. Used on Spaces (the About tab), events and projects; the Admin panel's
 * "Edit About" opens the same editor. Saving goes through setPageAbout and the audit log.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ABOUT_LIMITS, type PageKind } from '@/core/about';
import type { WriteResult } from '@/core/profile/schema';
import { Button, ErrorList } from '@/design-system';
import { RichText, RichTextField } from '@/features/richtext';
import { useT } from '@/core/i18n';
import { TranslatedRichText } from '@/features/languages/Translated';
import type { TranslateKind } from '@/core/translate';

export interface EditableAboutProps {
  kind: PageKind;
  /** The page's name, for labels ("About Crew Call"). */
  name: string;
  text: string;
  canEdit: boolean;
  /** Controlled, so the Admin panel can open the editor too. */
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  onSave: (text: string) => Promise<WriteResult<string>>;
  /** Shown above the text (e.g. the "About this Space" heading). */
  heading?: ReactNode;
  size?: 'sm' | 'md';
  className?: string;
  /** Show the text in the reader's language (Languages module), e.g. an event's description. */
  translate?: { kind: TranslateKind; id: string; field: string };
  /** The page draws its own Edit button (the cinematic event page puts it in the About card's corner). */
  hideEditButton?: boolean;
}

export function EditableAbout({ kind, name, text, canEdit, editing, onEditingChange, onSave, heading, size = 'md', className, translate, hideEditButton = false }: EditableAboutProps) {
  const { t } = useT('admin');
  const labelId = useId();
  const [draft, setDraft] = useState(text);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(editing);

  useEffect(() => {
    if (editing && !wasEditing.current) { setDraft(text); setErrors([]); }
    // Back to the button that opened the editor, so keyboard users don't lose their place.
    if (!editing && wasEditing.current) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing, text]);

  if (!canEdit && !text) return heading ? <div className={className}>{heading}</div> : null;
  const editable = canEdit && editing;

  return (
    <div className={className}>
      {heading}
      {editable ? (
        <form
          className="mt-3 flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const result = await onSave(draft);
            setBusy(false);
            if (!result.ok) return setErrors(result.errors);
            onEditingChange(false);
          }}
        >
          <span id={labelId} className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('EditableAbout.about', { name })}</span>
          <RichTextField labelId={labelId} value={draft} onChange={setDraft} maxLength={ABOUT_LIMITS[kind].max} variant="full" size="sm" />
          {errors.length > 0 && <ErrorList errors={errors} />}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy} className="px-4 py-2.5">{busy ? t('common:saving') : t('EditableAbout.save')}</Button>
            <Button type="button" variant="ghost" className="px-4 py-2.5" onClick={() => onEditingChange(false)}>{t('common:cancel')}</Button>
          </div>
        </form>
      ) : (
        <>
          {text ? (translate ? <TranslatedRichText {...translate} text={text} size={size} className="mt-3 text-text/90" /> : <RichText text={text} size={size} className="mt-3 text-text/90" />) : <p className="mt-3 text-sm text-muted">{t('EditableAbout.empty')}</p>}
          {canEdit && !hideEditButton && (
            <Button ref={editButton} type="button" variant="ghost" className="mt-2 px-0 py-1.5" aria-label={t('EditableAbout.editLabel', { name })} onClick={() => onEditingChange(true)}>
              {t('EditableAbout.edit')}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
