import clsx from 'clsx';
import { Fragment, useId, useRef, useState } from 'react';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { videoValueError } from '@/core/profile/schema';
import { tmdbPosterUrl } from '@/core/profile/links';
import { fieldPlaceholderText, fieldText, optionText, sectionDescriptionText, sectionText, type FieldDef, type PortfolioSectionDef } from '@/core/taxonomy';
import { useT } from '@/core/i18n';
import type { PortfolioEntry } from '@/core/types';
import { Button, MockBadge, Still } from '@/design-system';
import { RichTextField } from '@/features/richtext';
import { ReelAutofill } from './ReelAutofill';
import { ReelKindField } from './ReelKindField';

let tempSeq = 0;
const newEntry = (): PortfolioEntry => ({ id: `pe-draft-${Date.now().toString(36)}-${++tempSeq}`, values: {} });

const inputClass = 'w-full border border-line bg-[var(--color-input)] px-3 py-2.5 text-sm placeholder:text-muted focus:border-tungsten focus:outline-none';

function FieldInput({ sectionId, field, value, onChange, entryLabel }: { sectionId: string; field: FieldDef; value: string; onChange: (v: string) => void; entryLabel: string }) {
  const { t } = useT('profiles');
  const id = useId();
  const fieldLabel = fieldText(sectionId, field);
  const placeholder = fieldPlaceholderText(sectionId, field);
  const label = (
    <label htmlFor={id} className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
      {fieldLabel}{field.required && field.type !== 'media' && <span className="text-tungsten"> *</span>}
      <span className="sr-only"> {t('FieldInput.srFor', { item: entryLabel })}</span>
    </label>
  );
  if (field.type === 'media') {
    return (
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{fieldLabel}</p>
        <div className="flex items-center gap-3 border border-dashed border-line p-3">
          <Still still={{ from: '#3a3226', to: '#0b0b0d', alt: '' }} decorative className="size-12 shrink-0" />
          <p className="text-xs text-muted">{t('FieldInput.mediaNote')}</p>
        </div>
      </div>
    );
  }
  if (field.type === 'video') return <VideoField id={id} label={label} placeholder={placeholder} value={value} onChange={onChange} />;
  if (field.type === 'longText') {
    return (
      <div>
        <span id={`${id}-label`} className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{fieldLabel}<span className="sr-only"> {t('FieldInput.srFor', { item: entryLabel })}</span></span>
        <RichTextField id={id} labelId={`${id}-label`} value={value} placeholder={placeholder} onChange={onChange} variant="compact" size="sm" maxLength={600} />
      </div>
    );
  }
  if (field.type === 'select') {
    return (
      <div>{label}
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
          <option value="">{t('FieldInput.choose')}</option>
          {field.options?.map((o) => <option key={o} value={o}>{optionText(o)}</option>)}
        </select>
      </div>
    );
  }
  return (
    <div>{label}
      <input
        id={id}
        type={field.type === 'url' ? 'url' : 'text'}
        inputMode={field.type === 'year' ? 'numeric' : undefined}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
      />
    </div>
  );
}

/**
 * A reel's video (Joey, 2026-11-12): members paste a YouTube or Vimeo link; nobody uploads video,
 * except Super Admins, who can also add a file (mock: this browser session only).
 */
function VideoField({ id, label, placeholder, value, onChange }: { id: string; label: React.ReactNode; placeholder?: string; value: string; onChange: (v: string) => void }) {
  const { t } = useT('profiles');
  const { viewer } = useViewer();
  const canUpload = isSuperAdmin(viewer);
  const fileInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const uploaded = value.startsWith('blob:');
  const problem = value && !uploaded ? videoValueError(value, { allowUpload: canUpload }) : null;
  return (
    <div className="sm:col-span-2">{label}
      <input id={id} type="url" inputMode="url" value={uploaded ? '' : value} placeholder={uploaded ? t('VideoField.uploadedFile') : placeholder} onChange={(e) => onChange(e.target.value.trim())} aria-invalid={Boolean(problem) || undefined} aria-describedby={`${id}-help`} className={inputClass} />
      <p id={`${id}-help`} className={clsx('mt-1 text-xs', problem ? 'text-danger' : 'text-muted')}>
        {problem ?? (uploaded ? t('VideoField.usingUploaded') : t('VideoField.pasteLink'))}
      </p>
      {canUpload && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => fileInput.current?.click()}>{uploaded ? t('VideoField.replaceFile') : t('VideoField.uploadFile')}</Button>
          <input ref={fileInput} type="file" accept="video/mp4,video/webm,video/quicktime" className="sr-only" tabIndex={-1} aria-label={t('VideoField.chooseFile')}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              if (!/^video\/(mp4|webm|quicktime)$/.test(file.type)) return setError(t('VideoField.wrongType'));
              setError(null);
              onChange(URL.createObjectURL(file));
            }} />
          <MockBadge>{t('VideoField.mockUpload')}</MockBadge>
          {error && <p role="alert" className="w-full text-xs text-danger">{error}</p>}
        </div>
      )}
    </div>
  );
}

/** Edits the entries of one portfolio section, driven entirely by the section's field definitions. */
export function PortfolioSectionEditor({ section, entries, onChange }: { section: PortfolioSectionDef; entries: PortfolioEntry[]; onChange: (next: PortfolioEntry[]) => void }) {
  const { t } = useT('profiles');
  const name = sectionText(section);
  const atLimit = entries.length >= section.maxItems;
  const compact = section.fields.length === 1;

  // Reels only: a section with a video, a title and a length (switch video_autofill, off until the Super Admin turns it on).
  const autofill = ['video', 'title', 'length'].every((k) => section.fields.some((f) => f.key === k)) && isModuleOn('video_autofill');
  const kinds = section.layout === 'reel' && isModuleOn('video_types');

  function patch(id: string, values: PortfolioEntry['values']) {
    onChange(entries.map((e) => (e.id === id ? { ...e, values: { ...e.values, ...values } } : e)));
  }

  return (
    <section className="border border-line bg-surface p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="min-w-0 break-words font-display text-2xl">{name}</h3>
        <span className="text-xs text-muted">{t('PortfolioSectionEditor.count', { count: entries.length, max: section.maxItems })}</span>
      </div>
      <p className="mt-1 text-sm text-muted">{sectionDescriptionText(section)}</p>
      {section.fields.some((f) => f.type === 'media') && <MockBadge className="mt-2">{t('PortfolioSectionEditor.mockMedia')}</MockBadge>}

      <ol className={clsx('mt-4 flex flex-col gap-3', compact && 'sm:grid sm:grid-cols-2')}>
        {entries.map((entry, i) => {
          const entryLabel = t('PortfolioSectionEditor.item', { section: name, n: i + 1 });
          const creditPoster = section.layout === 'credits' ? tmdbPosterUrl(entry.values.poster) : null;
          return (
            <li key={entry.id} className="border border-line/70 p-3">
              {creditPoster && (
                <div className="mb-3 flex items-center gap-3">
                  <img src={creditPoster} alt="" loading="lazy" decoding="async" className="h-14 w-9 shrink-0 rounded-sm border border-line/60 object-cover" />
                  <button
                    type="button"
                    onClick={() => patch(entry.id, { poster: '' })}
                    className="text-xs text-muted underline-offset-4 hover:text-danger hover:underline"
                  >
                    {t('ImportCredits.removePoster')}<span className="sr-only"> {entryLabel}</span>
                  </button>
                </div>
              )}
              <div className={clsx('grid gap-3', !compact && 'sm:grid-cols-2')}>
                {section.fields.map((f) => (
                  <Fragment key={f.key}>
                    <FieldInput sectionId={section.id} field={f} entryLabel={entryLabel} value={entry.values[f.key] ?? ''} onChange={(v) => patch(entry.id, { [f.key]: v })} />
                    {autofill && f.key === 'video' && (
                      <ReelAutofill url={entry.values.video ?? ''} title={entry.values.title ?? ''} length={entry.values.length ?? ''} itemLabel={entryLabel} onFill={(v) => patch(entry.id, v)} />
                    )}
                  </Fragment>
                ))}
                {kinds && <ReelKindField section={section} value={entry.values.kind ?? ''} onChange={(kind) => patch(entry.id, { kind })} entryLabel={entryLabel} inputClass={inputClass} />}
              </div>
              <button
                type="button"
                onClick={() => onChange(entries.filter((e) => e.id !== entry.id))}
                className="mt-3 text-xs text-muted underline-offset-4 hover:text-danger hover:underline"
              >
                {t('common:remove')}<span className="sr-only"> {entryLabel}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <Button type="button" variant="secondary" className="mt-4" disabled={atLimit} onClick={() => onChange([...entries, newEntry()])}>
        {t('PortfolioSectionEditor.addTo', { section: name.toLowerCase() })}
      </Button>
    </section>
  );
}
