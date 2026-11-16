/** Settings, Language: the picker, and the member's own switch for translating what other members write. */
import { useState } from 'react';
import { Switch } from '@/design-system';
import { useT } from '@/core/i18n';
import { setMyLanguage } from '@/core/languages';
import { useViewer } from '@/core/auth/useViewer';
import { LanguagePicker } from './LanguagePicker';
import { useLanguageConfig, useMyLanguage, useRefreshLanguages } from './useLanguages';

export function LanguageSettingsSection() {
  const { t, i18n } = useT('languages');
  const { config } = useLanguageConfig();
  const { mine } = useMyLanguage();
  const { viewer } = useViewer();
  const refresh = useRefreshLanguages();
  const [error, setError] = useState<string | null>(null);
  if (!config.module) return null;
  const auto = mine?.autoTranslate ?? true;
  const setAuto = async (next: boolean) => {
    setError(null);
    const r = await setMyLanguage(viewer, mine?.language ?? (config.languages.includes(i18n.language) ? i18n.language : null), next);
    if (!r.ok) setError(r.error);
    void refresh();
  };
  return (
    <section aria-labelledby="settings-language" className="grid gap-4 border border-line bg-surface p-4 sm:p-5">
      <div>
        <h2 id="settings-language" className="text-lg font-semibold">{t('Settings.title')}</h2>
        <p className="mt-1 text-sm text-muted">{t('Settings.intro')}</p>
      </div>
      <LanguagePicker />
      {config.translateOn && viewer.member && (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-56">
            <p id="auto-translate-label" className="text-sm font-medium">{t('Settings.autoTitle')}</p>
            <p id="auto-translate-help" className="mt-1 text-sm text-muted">{t('Settings.autoHelp')}</p>
          </div>
          <Switch checked={auto} onChange={(v) => void setAuto(v)} label={t('Settings.autoTitle')} describedBy="auto-translate-help" />
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </section>
  );
}
