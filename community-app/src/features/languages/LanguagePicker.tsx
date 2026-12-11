/**
 * The language picker (Languages module): in Settings, the site footer and onboarding. Each language is listed by its
 * own name ("Español", "Français"), so anyone can find theirs. Members' choice is saved to their account; visitors'
 * in this browser. A native select: it never cuts a name off and works with every screen reader and phone.
 */
import clsx from 'clsx';
import { useId, useState } from 'react';
import { currentLanguage, languageMeta, showLanguage, useT } from '@/core/i18n';
import { saveVisitorLanguage, setMyLanguage } from '@/core/languages';
import { useViewer } from '@/core/auth/useViewer';
import { useLanguageConfig, useRefreshLanguages } from './useLanguages';

export function LanguagePicker({ variant = 'field', className, onChosen }: { variant?: 'field' | 'compact'; className?: string; onChosen?: (code: string) => void }) {
  const { t, i18n } = useT('languages');
  const { config } = useLanguageConfig();
  const { viewer } = useViewer();
  const refresh = useRefreshLanguages();
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const value = config.languages.includes(i18n.language) ? i18n.language : currentLanguage();

  if (!config.module || config.languages.length < 2) return null;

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

  return (
    <div className={clsx(variant === 'compact' ? 'flex flex-wrap items-center gap-2 text-xs' : 'grid gap-1.5', className)}>
      <label htmlFor={id} className={clsx(variant === 'compact' ? 'text-muted' : 'text-sm font-medium')}>
        <span aria-hidden className="me-1">🌐</span>{t('Picker.label')}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => void choose(e.target.value)}
        className={clsx(
          'min-w-0 max-w-full border border-line bg-surface-2 text-text',
          variant === 'compact' ? 'px-2 py-1 text-xs' : 'w-full px-3 py-2 text-sm sm:w-72',
        )}
      >
        {config.languages.map((code) => {
          const meta = languageMeta(code);
          return <option key={code} value={code} lang={code}>{meta.native}</option>;
        })}
      </select>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
