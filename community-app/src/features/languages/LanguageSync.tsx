/**
 * Decides the language on screen (Languages module) and keeps it in step: the member's saved choice, else this
 * browser's choice, else the browser's language if the site offers it, else English (core/languages/choose.ts).
 * A visitor who picked a language and then signs in keeps it: it's saved to their account once, if they had none.
 */
import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { browserLanguages, showLanguage } from '@/core/i18n';
import { chooseLanguage, readVisitorLanguage, setMyLanguage } from '@/core/languages';
import { useViewer } from '@/core/auth/useViewer';
import { useLanguageConfig, useMyLanguage } from './useLanguages';
import { useChapterSite } from '@/features/chapters/ChapterSite';

export function LanguageSync() {
  const { config, loaded } = useLanguageConfig();
  const { mine, loaded: mineLoaded, memberId } = useMyLanguage();
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const carried = useRef<string | null>(null);
  const site = useChapterSite();

  useEffect(() => {
    if (!loaded || !mineLoaded) return;
    const visitor = readVisitorLanguage();
    const next = chooseLanguage({ module: config.module, offered: config.languages, member: mine?.language, visitor, site: site.chapter?.language, browser: browserLanguages() });
    void showLanguage(next);
    // Carry a choice made before signing in over to the account, once.
    if (memberId && mine && !mine.language && visitor && config.languages.includes(visitor) && carried.current !== memberId) {
      carried.current = memberId;
      void setMyLanguage(viewer, visitor).then((r) => { if (r.ok) void qc.invalidateQueries({ queryKey: ['languages', 'mine'] }); });
    }
  }, [config, loaded, mine, mineLoaded, memberId, viewer, qc, site.chapter?.language]);

  return null;
}
