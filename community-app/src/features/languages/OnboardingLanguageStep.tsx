/**
 * Onboarding: "Choose your language", a step anyone can skip. Shown once at the top of setup while the Languages
 * module is on and offers more than English; picking a language, "Not now" or the close button all put it away for
 * this browser, for good (localStorage, like before). It waits while the member is in a required welcome gate or the
 * guided tour (useSetupQuiet, WELCOME-001), so it never sits on top of the required setup steps. The close button only
 * appears while the welcome flow is in use (code_of_conduct, profile_required or guided_tour on); with all three off the
 * card is exactly as before ("Not now" still puts it away).
 */
import { useState } from 'react';
import { Button } from '@/design-system';
import { conductOn } from '@/core/conduct';
import { profileRequiredOn } from '@/core/profileRequired';
import { tourOn } from '@/core/tour';
import { useSetupQuiet } from '@/features/welcome/useSetupQuiet';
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
  const quiet = useSetupQuiet();
  if (done || quiet || !config.module || config.languages.length < 2) return null;
  const finish = () => { markDone(); setDone(true); };
  const welcomeFlow = conductOn() || profileRequiredOn() || tourOn();
  return (
    <section aria-labelledby="onboarding-language" className="relative grid gap-3 border border-line bg-surface p-4 sm:p-5">
      {welcomeFlow && (
        <button type="button" onClick={finish} aria-label={t('Onboarding.close')}
          className="absolute end-2 top-2 grid size-10 place-items-center text-xl leading-none text-muted hover:text-tungsten">
          <span aria-hidden>×</span>
        </button>
      )}
      <div className={welcomeFlow ? 'pe-10' : undefined}>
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
