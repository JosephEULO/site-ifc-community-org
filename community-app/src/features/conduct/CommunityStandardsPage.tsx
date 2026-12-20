/**
 * Community Standards (MEM-001, owner 2026-12-19): the plain-language public page members read about what happens when the
 * Kindness Code is broken, the five levels, the AI Moderator, and appeals. Linked from the Kindness Code page and from
 * every suspension email. Anyone can read it; the staff guide in Admin, Moderation goes into more detail.
 */
import { Link } from 'react-router';
import { useT } from '@/core/i18n';
import { AI_HOLD_DAYS, APPEAL_DAYS, L3_FIRST_DAYS, L3_REPEAT_DAYS } from '@/core/memberActions';

const LEVELS = [1, 2, 3, 4, 5] as const;

export function CommunityStandardsPage() {
  const { t } = useT('memberActions');
  return (
    <article aria-labelledby="standards-title" className="mx-auto max-w-[72ch] pb-8 text-base leading-relaxed text-text/90">
      <p className="label-caps text-tungsten">{t('standards.eyebrow')}</p>
      <h1 id="standards-title" className="mt-2 font-display text-4xl leading-tight sm:text-5xl">{t('standards.title')}</h1>
      <p className="mt-3 text-lg text-muted">{t('standards.intro')}</p>
      <h2 className="mt-8 font-display text-2xl">{t('standards.levelsTitle')}</h2>
      <ol className="mt-3 flex flex-col gap-3" data-testid="standards-levels">
        {LEVELS.map((l) => (
          <li key={l}>
            <strong>{t('guidelines.levelN', { n: l })}: {t(`levels.${l}.name`)}.</strong>{' '}
            <span>{t(`levels.${l}.long`, { first: L3_FIRST_DAYS, repeat: L3_REPEAT_DAYS })}</span>
          </li>
        ))}
      </ol>
      <h2 className="mt-8 font-display text-2xl">{t('standards.seriousTitle')}</h2>
      <p className="mt-2">{t('standards.serious')}</p>
      <h2 className="mt-8 font-display text-2xl">{t('standards.aiTitle')}</h2>
      <p className="mt-2">{t('standards.ai', { days: AI_HOLD_DAYS })}</p>
      <h2 className="mt-8 font-display text-2xl">{t('standards.appealsTitle')}</h2>
      <p className="mt-2">{t('standards.appeals', { days: APPEAL_DAYS })}</p>
      <p className="mt-10 border-t border-line pt-6 text-sm text-muted">
        <Link to="/code-of-conduct" className="text-tungsten underline underline-offset-2 hover:no-underline">{t('standards.readCode')}</Link>
        {' · '}
        <Link to="/help" className="text-tungsten underline underline-offset-2 hover:no-underline">{t('notice.support')}</Link>
      </p>
    </article>
  );
}
