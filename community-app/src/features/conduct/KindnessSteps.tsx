/**
 * The Collective Kindness Code agree screen as four short cards (KC-004, switch kindness_cards_split, off; owner Dec 20,
 * 2026: "break that into like separate cards so people can get a little bit at a time", four cards chosen). One idea per
 * card, each fitting a phone screen (390x844) without scrolling:
 *   1. Welcome: the intro heading and line (or the "updated" ones, KC-002), the eyebrow, the title, the subtitle, where.
 *   2. What we stand for: the four values with their icons.
 *   3. We do and We don't: side by side on a computer (row n lined up with row n), stacked on a phone.
 *   4. We look out for each other: the report box, then the agree area (the membership note, the ONE tick box, Agree,
 *      the error and the version line), the same KindnessAgreement the single card uses.
 * Every word is the single card's (the conduct namespace); only "Step X of 4", "Next" and "Back" are new. There is one
 * agreement, on the last card, and it posts the same version (Version 1, or Version 2 while kindness_code_v2 is on).
 *
 * Accessible: four dots (decorative) and "Step X of 4" in a polite live region, so moving card to card is announced;
 * Back and Next are real buttons; each move puts focus on the new card's heading; "Read the full Code" is on every card;
 * the slide-in is skipped under prefers-reduced-motion (.kc-step-in in styles.css). Every card has a heading at the
 * card-title level, and cards 2 to 4 keep the Code's name as a hidden heading above it, so the outline stays whole.
 * The owner's colours are the single card's (KC_COLOURS), scoped to this screen.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { CONDUCT_PATH, currentConduct } from '@/core/conduct';
import { useT } from '@/core/i18n';
import { DO_KEYS, DONT_KEYS, HEADING, KC_COLOURS, KindnessAgreement, TITLE_FONT, VALUE_KEYS, ValueIcon, type Level } from './KindnessCard';

const TOTAL = 4;
/** The id suffix of each card's heading (the one that takes focus). Card 1's is the intro heading, as on the single card. */
const HEADING_IDS = ['intro', 'values', 'do', 'look'] as const;

export function KindnessSteps({ titleId, level = 2, updated = false, onFullCode, onAgreed }: {
  titleId: string;
  level?: Level;
  /** The member agreed to an older version: card 1 says the Code was updated (KC-002). */
  updated?: boolean;
  /** Called when "Read the full Code" is followed (the pop-up uses it to let the page through). */
  onFullCode?: () => void;
  /** Runs once the agreement is saved. */
  onAgreed: () => void;
}) {
  const { t } = useT('conduct');
  const [step, setStep] = useState(0);
  const moved = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const [Intro, Title] = HEADING[level];
  const headingId = (i: number) => `${titleId}-${HEADING_IDS[i]}`;

  // After Back or Next (not on first show: the pop-up puts focus on the intro itself), the new card's heading takes
  // focus and the screen goes back to its top, so the dots and the heading are in view.
  useEffect(() => {
    if (!moved.current) return;
    root.current?.scrollIntoView?.({ block: 'start' });
    document.getElementById(headingId(step))?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);
  const go = (n: number) => { moved.current = true; setStep(n); };

  const cardHeading = 'outline-none';
  const hiddenName = step > 0 && <Intro className="sr-only" lang="en">{t('names.conduct')}</Intro>;

  return (
    <div ref={root} data-theme="dark" style={KC_COLOURS} data-step={step + 1}
      className="kc-screen kc-steps scroll-mt-3 rounded-2xl bg-[var(--kc-ground)] px-2.5 pb-3 pt-3 text-[var(--kc-text)] sm:px-5 sm:pb-5 sm:pt-5">
      {hiddenName}
      <div className="mb-2.5 flex flex-col items-center gap-1.5 sm:mb-4">
        <ol aria-hidden="true" className="flex gap-2">
          {Array.from({ length: TOTAL }, (_, i) => (
            <li key={i} className={`size-2.5 rounded-full transition-colors ${i === step ? 'bg-[var(--kc-gold)]' : i < step ? 'bg-[var(--kc-gold)]/45' : 'bg-[var(--kc-line)]'}`} />
          ))}
        </ol>
        <p aria-live="polite" aria-atomic="true" className="text-xs font-semibold tracking-wide text-[var(--kc-muted)]">
          {t('Steps.progress', { step: step + 1, total: TOTAL })}
        </p>
      </div>

      <section key={step} aria-labelledby={headingId(step)}
        className="kc-card kc-step-in rounded-2xl border border-[var(--kc-line)] border-t-[3px] border-t-[var(--kc-gold)] bg-[var(--kc-card)] px-4 pb-4 pt-5 shadow-2xl sm:px-11 sm:pb-6 sm:pt-8">
        {step === 0 && (
          <div className="text-center">
            <Intro id={headingId(0)} tabIndex={-1} className={`text-xl font-semibold text-[var(--kc-text)] sm:text-2xl ${cardHeading}`}>{t(updated ? 'Agree.updatedHeading' : 'Agree.heading')}</Intro>
            <p id={`${titleId}-introline`} className="mt-2 text-[15px] leading-relaxed text-[var(--kc-muted)]">{updated ? t('Agree.updatedIntro', { version: currentConduct().version }) : t('Agree.intro')}</p>
            <div className="mx-auto mt-6 max-w-xl border-t border-[var(--kc-line)] pt-6 text-start sm:mt-8 sm:pt-8">
              <p className="text-[0.8rem] font-bold uppercase tracking-[0.1em] text-[var(--kc-gold)]">{t('Card.eyebrow')}</p>
              <Title id={titleId} lang="en" className="mt-1.5" style={TITLE_FONT}>
                <span className="text-[var(--kc-text)]">{t('names.cardTitleTop')}</span>{' '}
                <span className="text-[var(--kc-gold)]">{t('names.cardTitleBottom')}</span>
              </Title>
              <p className="mt-4 text-base font-semibold">{t('Card.subtitle')}</p>
              <p className="mt-1.5 text-[15px] italic leading-snug text-[var(--kc-muted)]">{t('Card.where')}</p>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="rounded-xl border border-[var(--kc-gold)] px-4 pb-5 pt-5 sm:px-6">
            <Title id={headingId(1)} tabIndex={-1} className={`text-center text-[18px] font-bold uppercase tracking-[0.1em] text-[var(--kc-gold)] ${cardHeading}`}>{t('Card.valuesTitle')}</Title>
            <ul aria-labelledby={headingId(1)} className="mt-5 grid gap-x-10 gap-y-4 sm:grid-cols-2 sm:gap-y-5">
              {VALUE_KEYS.map((k) => (
                <li key={k} className="flex gap-3 text-[15px] leading-relaxed">
                  <ValueIcon name={k} />
                  <span>
                    <strong className="block font-bold text-[var(--kc-gold)]">{t(`Card.values.${k}.name`)}</strong>
                    <span>{t(`Card.values.${k}.text`)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* We do / We don't: row n lines up with row n across the columns (subgrid); stacked and a little tighter on phones. */}
        {step === 2 && (
          <div className="flex flex-col gap-3.5 sm:grid sm:grid-cols-2 sm:grid-rows-[repeat(7,auto)] sm:gap-x-8 sm:gap-y-2.5">
            {([['do', DO_KEYS, 'var(--kc-green)', '✓'], ['dont', DONT_KEYS, 'var(--kc-red)', '×']] as const).map(([side, keys, colour, mark]) => (
              <div key={side} className={`sm:row-span-7 sm:grid sm:grid-rows-subgrid sm:gap-y-2.5 ${side === 'dont' ? 'border-t border-[var(--kc-line)] pt-3.5 sm:border-t-0 sm:pt-0' : ''}`}>
                <Title id={`${titleId}-${side}`} tabIndex={side === 'do' ? -1 : undefined} className={`text-[0.8rem] font-bold uppercase tracking-[0.12em] ${cardHeading}`} style={{ color: colour }}>{t(side === 'do' ? 'Card.doTitle' : 'Card.dontTitle')}</Title>
                <ul aria-labelledby={`${titleId}-${side}`} className="mt-2 flex flex-col gap-1.5 sm:row-span-6 sm:mt-1.5 sm:grid sm:grid-rows-subgrid sm:gap-y-2.5">
                  {keys.map((k) => (
                    <li key={k} className="flex gap-2.5 text-[14.5px] leading-snug sm:gap-3 sm:text-[15px]">
                      <span aria-hidden className="w-4 shrink-0 font-bold" style={{ color: colour }}>{mark}</span>
                      <span>{t(`Card.${side}.${k}`)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}

        {step === 3 && (
          <>
            {/* The report box's words are the single card's; its lead is this card's heading. */}
            <div className="rounded-xl border border-[var(--kc-line)] border-l-[3px] border-l-[var(--kc-gold)] bg-white/[0.02] px-4 py-3 text-[15px] leading-snug sm:px-5 sm:py-3.5 sm:leading-relaxed">
              <Title id={headingId(3)} tabIndex={-1} className={`inline text-[15px] font-bold text-[var(--kc-gold)] ${cardHeading}`}>{t('Card.calloutLead')}</Title>{' '}
              {t('Card.calloutAnd')} <em>{t('Card.calloutLookOut')}</em> {t('Card.calloutBody')}
            </div>
            <div className="pt-3 sm:pt-5">
              <KindnessAgreement onAgreed={onAgreed} compact />
            </div>
          </>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-2 gap-y-3 border-t border-[var(--kc-line)] pt-3 sm:mt-6 sm:flex-nowrap sm:pt-4">
          <div className="min-w-[5.5rem]">
            {step > 0 && (
              <button type="button" onClick={() => go(step - 1)}
                className="whitespace-nowrap rounded-lg border border-[var(--kc-line)] px-4 py-2.5 text-sm font-semibold text-[var(--kc-text)] transition hover:border-[var(--kc-muted)]">
                <span aria-hidden>← </span>{t('Steps.back')}
              </button>
            )}
          </div>
          <Link to={CONDUCT_PATH} onClick={onFullCode} className="order-last w-full text-center text-sm font-bold text-[var(--kc-gold)] underline-offset-4 hover:underline focus-visible:underline sm:order-none sm:w-auto">
            {t('Card.fullCode')}{'\u00a0'}<span aria-hidden>→</span>
          </Link>
          <div className="flex min-w-[5.5rem] justify-end">
            {step < TOTAL - 1 && (
              <button type="button" onClick={() => go(step + 1)}
                className="whitespace-nowrap rounded-lg bg-[var(--kc-gold)] px-5 py-2.5 text-sm font-bold text-[#141006] transition hover:brightness-110 active:brightness-95">
                {t('Steps.next')}<span aria-hidden> →</span>
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
