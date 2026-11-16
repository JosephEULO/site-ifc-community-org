/**
 * Onboarding: "Choose your language", a step anyone can skip. Shown once at the top of setup while the Languages
 * module is on and offers more than English; picking a language or skipping both put it away for this browser.
 */
import { useState } from 'react';
import { Button } from '@/design-system';
import { useT } from '@/core/i18n';
import { LanguagePicker } from './LanguagePicker';
import { useLanguageConfig } from './useLanguages';

const DONE_KEY = 'ifc-onboarding-language-done';
const isDone = () => { try { return window.localStorage.getItem(DONE_KEY) === '1'; } catch { return false; } };
const markDone = () => { try { window.localStorage.setItem(DONE_KEY, '1'); } catch { /* ignore */ } };

export function OnboardingLanguageStep() {
  const { t } = useT('languages');
  const { config } = useLanguageConfig();
  const [done, setDone] = useState(isDone);
  if (done || !config.module || config.languages.length < 2) return null;
  const finish = () => { markDone(); setDone(true); };
  return (
    <section aria-labelledby="onboarding-language" className="grid gap-3 border border-line bg-surface p-4 sm:p-5">
      <div>
        <h2 id="onboarding-language" className="text-lg font-semibold">{t('Onboarding.title')}</h2>
        <p className="mt-1 text-sm text-muted">{t('Onboarding.intro')}</p>
      </div>
      <LanguagePicker />
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={finish} className="px-4 py-2">{t('Onboarding.useThis')}</Button>
        <Button type="button" variant="ghost" onClick={finish} className="px-4 py-2">{t('Onboarding.notNow')}</Button>
      </div>
    </section>
  );
}
