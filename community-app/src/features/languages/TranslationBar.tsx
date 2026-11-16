/**
 * The small line under a translated post, comment, message, bio or description: "Translated from Spanish · See
 * original" (toggles back and forth), or a Translate button when the reader turned automatic translation off or the
 * service is out. Shows nothing for text already in the reader's language.
 */
import clsx from 'clsx';
import { currentLocale, useT } from '@/core/i18n';
import type { MemberText } from './useMemberText';

/** "Spanish" in the reader's language ("español", "espagnol", "espanhol"), as that language writes it mid-sentence. */
export function languageName(code: string, locale = currentLocale()): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function TranslationBar({ tr, className }: { tr: MemberText; className?: string }) {
  const { t } = useT('languages');
  if (tr.loading) return <p className={clsx('mt-1 text-xs text-muted', className)} aria-live="polite">{t('Bar.translating')}</p>;
  if (tr.translated && tr.from) {
    return (
      <p className={clsx('mt-1 flex flex-wrap items-center gap-x-1 text-xs text-muted', className)}>
        <span>{tr.showingOriginal ? t('Bar.original', { language: languageName(tr.from) }) : t('Bar.translatedFrom', { language: languageName(tr.from) })}</span>
        <span aria-hidden>·</span>
        <button type="button" onClick={tr.toggle} className="font-medium text-tungsten underline-offset-2 hover:underline">
          {tr.showingOriginal ? t('Bar.seeTranslation') : t('Bar.seeOriginal')}
        </button>
      </p>
    );
  }
  if (tr.canTranslate) {
    return (
      <p className={clsx('mt-1 text-xs', className)}>
        <button type="button" onClick={tr.translate} className="font-medium text-tungsten underline-offset-2 hover:underline">{t('Bar.translate')}</button>
      </p>
    );
  }
  return null;
}
