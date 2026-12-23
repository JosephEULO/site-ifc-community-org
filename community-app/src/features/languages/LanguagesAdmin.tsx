/**
 * Admin, Modules, under the Languages switch: which languages members can pick (English always), the automatic
 * translation switch, and how much of today's free translation allowance is used. Super Admin only.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Switch } from '@/design-system';
import { fmtNumber, LANGUAGES, useT } from '@/core/i18n';
import { getTranslationUsage, setLanguageSettings } from '@/core/languages';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { useLanguageConfig, useRefreshLanguages } from './useLanguages';

export function LanguagesAdmin() {
  const { t } = useT('languages');
  const { viewer } = useViewer();
  const { config } = useLanguageConfig();
  const refresh = useRefreshLanguages();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { data: usage } = useQuery({ queryKey: ['languages', 'usage'], queryFn: getTranslationUsage, enabled: isSuperAdmin(viewer) });
  if (!isSuperAdmin(viewer) || !config.module) return null;

  const save = async (enabled: string[], auto: boolean) => {
    setSaving(true);
    setError(null);
    const r = await setLanguageSettings(viewer, enabled, auto);
    setSaving(false);
    if (!r.ok) setError(r.error);
    void refresh();
  };
  const toggle = (code: string, on: boolean) => save(on ? [...config.languages, code] : config.languages.filter((c) => c !== code), config.autoTranslate);

  return (
    <div className="w-full basis-full border-t border-line/60 pt-3">
      <p className="text-sm font-medium">{t('Admin.languagesTitle')}</p>
      <ul className="mt-2 grid gap-2 sm:grid-cols-2">
        {LANGUAGES.map((l) => (
          <li key={l.code} className="flex flex-wrap items-center justify-between gap-2 border border-line/60 px-3 py-2">
            <span className="min-w-0 break-words text-sm"><span lang={l.tag ?? l.code}>{l.native}</span> <span className="text-muted">({l.name})</span></span>
            <Switch
              checked={l.code === 'en' || config.languages.includes(l.code)}
              disabled={l.code === 'en' || saving}
              label={l.code === 'en' ? t('Admin.englishAlways') : t('Admin.offer', { language: l.native })}
              onChange={(on) => void toggle(l.code, on)}
            />
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-muted">{t('Admin.englishNote')}</p>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-sm font-medium">{t('Admin.autoTitle')}</p>
          <p id="admin-auto-translate" className="mt-0.5 text-sm text-muted">{t('Admin.autoHelp')}</p>
        </div>
        <Switch checked={config.autoTranslate} disabled={saving} label={t('Admin.autoTitle')} describedBy="admin-auto-translate" onChange={(on) => void save(config.languages, on)} />
      </div>
      <p className="mt-3 text-xs text-muted">
        {usage
          ? t('Admin.usage', { used: fmtNumber(usage.tokens), cap: fmtNumber(usage.cap), translations: fmtNumber(usage.translations), saved: fmtNumber(usage.saved) })
          : t('Admin.usagePreview')}
        {usage?.memberCap != null && <> {t('Admin.memberCap', { cap: fmtNumber(usage.memberCap) })}</>}
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-400">{error}</p>}
    </div>
  );
}
