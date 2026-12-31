/**
 * The language picker (Languages module): in Settings, the site footer and onboarding. Each language is listed by its
 * own name ("Español", "Français"), so anyone can find theirs. Members' choice is saved to their account; visitors'
 * in this browser. A line under it says what is still in English (LANG-016), once another language is showing;
 * `englishNote={false}` leaves it out where there is no room. A native select: it never cuts a name off and works with every screen reader and phone.
 */
import clsx from 'clsx';
import { useId, useState } from 'react';
import { currentLanguage, DEFAULT_LANGUAGE, languageMeta, showLanguage, useT } from '@/core/i18n';
import { saveVisitorLanguage, setMyLanguage } from '@/core/languages';
import { useViewer } from '@/core/auth/useViewer';
import { useLanguageConfig, useRefreshLanguages } from './useLanguages';

export function LanguagePicker({ variant = 'field', className, englishNote = true, onChosen }: { variant?: 'field' | 'compact' | 'card'; className?: string; englishNote?: boolean; onChosen?: (code: string) => void }) {
  const { t, i18n } = useT('languages');
  const { config } = useLanguageConfig();
  const { viewer } = useViewer();
  const refresh = useRefreshLanguages();
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const value = config.languages.includes(i18n.language) ? i18n.language : currentLanguage();

  if (!config.module || config.languages.length < 2) return null;

  const stillEnglish = !englishNote || value === DEFAULT_LANGUAGE ? undefined : `${id}-english`;

  const choose = async (code: string) => {
    setError(null);
    saveVisitorLanguage(code);
    await showLanguage(code);
    if (viewer.member) {
      const r = await setMyLanguage(viewer, code);
      if (!r.ok) setError(t('Picker.notSaved'));
    }
    void refresh();
    onChosen?.(code);
  };

  // 'card' (KC-008, the owner's Kindness Code card mockups): a gold globe mark and a small dark select at the card's top
  // right. The label stays for screen readers ("Language"); the globe is decorative.
  if (variant === 'card') {
    return (
      <div className={clsx('flex flex-wrap items-center justify-end gap-2', className)}>
        <label htmlFor={id} className="inline-flex text-[var(--kc-gold,#f0b23c)]">
          <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} className="size-5">
            <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z" />
          </svg>
          <span className="sr-only">{t('Picker.label')}</span>
        </label>
        <select id={id} value={value} onChange={(e) => void choose(e.target.value)} aria-describedby={stillEnglish}
          className="min-w-0 max-w-full rounded-md border border-white/5 bg-[#151417]/85 py-1.5 ps-3 pe-8 text-sm font-semibold text-[var(--kc-text,#f1ede6)]">
          {config.languages.map((code) => { const meta = languageMeta(code); return <option key={code} value={code} lang={meta.tag ?? code}>{meta.native}</option>; })}
        </select>
        {stillEnglish && <p id={stillEnglish} className="basis-full text-end text-xs text-[var(--kc-text,#f1ede6)]">{t('Picker.stillEnglish')}</p>}
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      </div>
    );
  }

  return (
    <div className={clsx(variant === 'compact' ? 'flex flex-wrap items-center gap-2 text-xs' : 'grid gap-1.5', className)}>
      <label htmlFor={id} className={clsx(variant === 'compact' ? 'text-muted' : 'text-sm font-medium')}>
        <span aria-hidden className="me-1">🌐</span>{t('Picker.label')}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => void choose(e.target.value)}
        aria-describedby={stillEnglish}
        className={clsx(
          'min-w-0 max-w-full border border-line bg-surface-2 text-text',
          variant === 'compact' ? 'px-2 py-1 text-xs' : 'w-full px-3 py-2 text-sm sm:w-72',
        )}
      >
        {config.languages.map((code) => {
          const meta = languageMeta(code);
          return <option key={code} value={code} lang={meta.tag ?? code}>{meta.native}</option>;
        })}
      </select>
      {stillEnglish && <p id={stillEnglish} className={clsx('text-muted', variant === 'compact' ? 'basis-full text-xs' : 'text-sm')}>{t('Picker.stillEnglish')}</p>}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
