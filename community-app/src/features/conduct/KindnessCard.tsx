/**
 * The Collective Kindness Code agree screen (KC-001, the owner's exact spec and mockup of Dec 19, 2026). Used in place by
 * the login pop-up (KindnessGate) and the /welcome/code-of-conduct page (AgreePage); the full Code stays in
 * src/legal/code-of-conduct.md (/code-of-conduct) and only this card is shortened.
 *
 * Top to bottom: the intro ("Welcome to the community. Before you begin." and a line), then the card: gold eyebrow, the
 * title on one line in Fraunces 37px weight 650 ("Kindness Code" in gold; loaded in index.html as a variable font, 600-800),
 * a semibold subtitle, an italic muted "where" line, the gold-bordered "What we stand for" box (four values with gold line
 * icons drawn here as inline SVG, aria-hidden, no icon library; two columns, one on phones), "We do" and "We don’t" with
 * their rows lined up across the two columns (a CSS subgrid; one column on phones), the report box with a gold left border
 * and a centred "Read the full Code" link. No version label in the card. KindnessAgreement is the area below the card.
 *
 * KC-002: the card shows the version that is current (Version 2 while kindness_code_v2 is on). A member asked again
 * because the Code changed (updated) sees a different intro ("We’ve updated the Kindness Code") above the same card. The
 * subtitle is the page's ("The Indie Film Collective Code of Conduct").
 *
 * The owner's colours are scoped to this screen (the --kc-* variables below), not the app's global tokens: ground #0b0b0e,
 * card #16151a with a 3px gold top border and 16px corners, lines #2a2930, text #f1ede6, muted #a8a4ad, gold #f0b23c,
 * green #7fd4b0, red #f08a7a. Body font Inter (the app's). The words are in the conduct namespace in every language; the
 * title is the Code's name and stays in English, like names.conduct.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { agreeToConduct, CONDUCT_PATH, currentConduct } from '@/core/conduct';
import { ErrorList, TextArrow } from '@/design-system';
import { useT } from '@/core/i18n';

export const DO_KEYS = ['kindness', 'respect', 'feedback', 'credit', 'writing', 'safety'] as const;
export const DONT_KEYS = ['rudeness', 'harass', 'share', 'promise', 'scams', 'pressure'] as const;
export const VALUE_KEYS = ['kindness', 'collaboration', 'fairness', 'honesty'] as const;
type ValueKey = (typeof VALUE_KEYS)[number];

/** The owner's colours, scoped to the Kindness Code screen. */
export const KC_COLOURS = {
  '--kc-ground': '#0b0b0e', '--kc-card': '#16151a', '--kc-line': '#2a2930', '--kc-text': '#f1ede6', '--kc-muted': '#a8a4ad',
  '--kc-gold': '#f0b23c', '--kc-green': '#7fd4b0', '--kc-red': '#f08a7a',
} as React.CSSProperties;
export const TITLE_FONT: React.CSSProperties = { fontFamily: "'Fraunces', Georgia, 'Times New Roman', serif", fontSize: '37px', fontWeight: 650, lineHeight: 1.1 };

/** The values' small gold line icons: a heart, two linked rings, scales, a speech bubble with a heart inside. */
export function ValueIcon({ name, className = 'mt-0.5 size-5 shrink-0 text-[var(--kc-gold)]' }: { name: ValueKey; className?: string }) {
  const shape = {
    kindness: <path d="M12 19.5s-7-4.3-7-9.4A3.8 3.8 0 0 1 12 8a3.8 3.8 0 0 1 7 2.1c0 5.1-7 9.4-7 9.4z" />,
    collaboration: <><circle cx="9" cy="12" r="4.6" /><circle cx="15" cy="12" r="4.6" /></>,
    fairness: <><path d="M12 4.5v14.5M8 19h8M5 7.5h14" /><path d="M5 7.5 2.6 13h4.8zM19 7.5 16.6 13h4.8z" /><path d="M2.6 13a2.4 1.8 0 0 0 4.8 0M16.6 13a2.4 1.8 0 0 0 4.8 0" /></>,
    honesty: <><path d="M4.5 5h15v11h-9l-4 3.5V16h-2z" /><path d="M12 13.3s-2.6-1.6-2.6-3.4a1.3 1.3 0 0 1 2.6-.6 1.3 1.3 0 0 1 2.6.6c0 1.8-2.6 3.4-2.6 3.4z" /></>,
  }[name];
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" className={className}>
      {shape}
    </svg>
  );
}

export type Level = 1 | 2;
export const HEADING = { 1: ['h1', 'h2', 'h3'], 2: ['h2', 'h3', 'h4'] } as const;

/**
 * The intro, the card and (children) the agree area under it. level 1 on the page (intro h1, title h2), level 2 in the
 * pop-up (intro h2, title h3). introId names the intro line (the pop-up's description); the intro heading takes focus.
 */
export function KindnessCard({ titleId, level = 2, children, onFullCode, updated = false }: {
  titleId: string;
  level?: Level;
  /** The member agreed to an older version: the intro says the Code was updated (KC-002). */
  updated?: boolean;
  /** The agree area, shown under the card (KindnessAgreement). */
  children?: React.ReactNode;
  /** Called when "Read the full Code" is followed (the pop-up uses it to let the page through). */
  onFullCode?: () => void;
}) {
  const { t } = useT('conduct');
  const [Intro, Title, Sub] = HEADING[level];
  return (
    <div data-theme="dark" style={KC_COLOURS} className="kc-screen rounded-2xl bg-[var(--kc-ground)] px-3 pb-5 pt-6 text-[var(--kc-text)] sm:px-5">
      <div className="mb-5 px-1 text-center sm:px-4">
        <Intro id={`${titleId}-intro`} tabIndex={-1} className="text-xl font-semibold text-[var(--kc-text)] outline-none sm:text-2xl">{t(updated ? 'Agree.updatedHeading' : 'Agree.heading')}</Intro>
        <p id={`${titleId}-introline`} className="mt-2 text-[15px] leading-relaxed text-[var(--kc-muted)]">{updated ? t('Agree.updatedIntro', { version: currentConduct().version }) : t('Agree.intro')}</p>
      </div>
      <section aria-labelledby={titleId} className="kc-card rounded-2xl border border-[var(--kc-line)] border-t-[3px] border-t-[var(--kc-gold)] bg-[var(--kc-card)] px-5 pb-6 pt-6 shadow-2xl sm:px-11 sm:pb-7 sm:pt-8">
        <p className="text-[0.8rem] font-bold uppercase tracking-[0.1em] text-[var(--kc-gold)]">{t('Card.eyebrow')}</p>
        <Title id={titleId} lang="en" className="mt-1.5" style={TITLE_FONT}>
          <span className="text-[var(--kc-text)]">{t('names.cardTitleTop')}</span>{' '}
          <span className="text-[var(--kc-gold)]">{t('names.cardTitleBottom')}</span>
        </Title>
        <p className="mt-4 text-base font-semibold">{t('Card.subtitle')}</p>
        <p className="mt-1.5 text-[15px] italic leading-snug text-[var(--kc-muted)]">{t('Card.where')}</p>

        <div className="mt-4 rounded-xl border border-[var(--kc-gold)] px-5 pb-5 pt-5 sm:-mx-1.5 sm:px-6">
          <Sub id={`${titleId}-values`} className="text-center text-[18px] font-bold uppercase tracking-[0.1em] text-[var(--kc-gold)]">{t('Card.valuesTitle')}</Sub>
          <ul aria-labelledby={`${titleId}-values`} className="mt-4 grid gap-x-10 gap-y-3 sm:grid-cols-2">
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

        {/* We do / We don't: row n lines up with row n across the columns (subgrid); one column on phones. */}
        <div className="mt-3 flex flex-col gap-6 sm:grid sm:grid-cols-2 sm:grid-rows-[repeat(7,auto)] sm:gap-x-8 sm:gap-y-2.5">
          {([['do', DO_KEYS, 'var(--kc-green)', '✓'], ['dont', DONT_KEYS, 'var(--kc-red)', '×']] as const).map(([side, keys, colour, mark]) => (
            <div key={side} className="border-t border-[var(--kc-line)] pt-5 sm:row-span-7 sm:grid sm:grid-rows-subgrid sm:gap-y-2.5">
              <Sub id={`${titleId}-${side}`} className="text-[0.8rem] font-bold uppercase tracking-[0.12em]" style={{ color: colour }}>{t(side === 'do' ? 'Card.doTitle' : 'Card.dontTitle')}</Sub>
              <ul aria-labelledby={`${titleId}-${side}`} className="mt-3 flex flex-col gap-2.5 sm:row-span-6 sm:mt-1.5 sm:grid sm:grid-rows-subgrid sm:gap-y-2.5">
                {keys.map((k) => (
                  <li key={k} className="flex gap-3 text-[15px] leading-snug">
                    <span aria-hidden className="w-4 shrink-0 font-bold" style={{ color: colour }}>{mark}</span>
                    <span>{t(`Card.${side}.${k}`)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <p className="mt-5 rounded-xl border border-[var(--kc-line)] border-s-[3px] border-s-[var(--kc-gold)] bg-white/[0.02] px-5 py-3.5 text-[15px] leading-relaxed">
          <strong className="font-bold text-[var(--kc-gold)]">{t('Card.calloutLead')}</strong> {t('Card.calloutAnd')}{' '}
          <em>{t('Card.calloutLookOut')}</em> {t('Card.calloutBody')}
        </p>

        <p className="mt-5 text-center text-sm">
          <Link to={CONDUCT_PATH} onClick={onFullCode} className="font-bold text-[var(--kc-gold)] underline-offset-4 hover:underline focus-visible:underline">
            {t('Card.fullCode')} <span aria-hidden><TextArrow /></span>
          </Link>
        </p>
      </section>
      {children && <div className="pt-5">{children}</div>}
    </div>
  );
}

/** The agree box and button under the card. onAgreed runs once the agreement is saved. */
/**
 * The agreement's state and its submit (KC-007): the tick, the "tick first" message, the save and its errors. Shared by
 * KindnessAgreement (the single card) and the fourth of the four cards, which lays the same box out differently and puts
 * Agree in its footer. Agree posts currentConduct().version, as before.
 */
export function useConductAgreement(onAgreed: () => void, boxRef?: React.RefObject<HTMLInputElement | null>) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [ticked, setTickedState] = useState(false);
  const [missing, setMissing] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const ownBox = useRef<HTMLInputElement>(null);
  const box = boxRef ?? ownBox;
  const setTicked = (on: boolean) => { setTickedState(on); if (on) setMissing(false); };

  async function agree(e: React.FormEvent) {
    e.preventDefault();
    if (!ticked) { setMissing(true); box.current?.focus(); return; }
    setBusy(true);
    const r = await agreeToConduct(viewer, currentConduct().version);
    setBusy(false);
    if (!r.ok) { setErrors(r.errors); return; }
    await qc.invalidateQueries({ queryKey: ['conduct-status'] });
    onAgreed();
  }
  return { ticked, setTicked, missing, errors, busy, box, agree };
}

export function KindnessAgreement({ onAgreed, boxRef, compact = false }: {
  onAgreed: () => void;
  boxRef?: React.RefObject<HTMLInputElement | null>;
  /** Tighter spacing (no longer used by the four cards since KC-007; kept for the option). */
  compact?: boolean;
}) {
  const { t } = useT('conduct');
  const { ticked, setTicked, missing, errors, busy, box, agree } = useConductAgreement(onAgreed, boxRef);

  return (
    <form onSubmit={agree} noValidate className={compact ? 'flex flex-col items-center gap-3 text-center' : 'flex flex-col items-center gap-4 text-center'}>
      <p className={compact ? 'w-full rounded-xl border border-[var(--kc-gold)] px-4 py-3 text-start text-[15px] leading-snug sm:text-base sm:leading-relaxed' : 'w-full rounded-xl border border-[var(--kc-gold)] px-5 py-4 text-start text-base leading-relaxed'}>{t('Agree.note')}</p>
      <div className="flex items-start gap-3 text-start">
        <input
          ref={box}
          id="conduct-agree"
          type="checkbox"
          checked={ticked}
          onChange={(e) => setTicked(e.target.checked)}
          aria-invalid={missing || undefined}
          aria-describedby="conduct-agree-error"
          className="mt-0.5 size-5 shrink-0 accent-[var(--kc-gold)]"
        />
        <label htmlFor="conduct-agree" className={compact ? 'text-[15px] leading-snug sm:text-base' : 'text-base leading-snug'}>{t('Agree.checkbox')}</label>
      </div>
      <button type="submit" disabled={busy} className={`min-w-28 rounded-lg bg-[var(--kc-gold)] px-8 ${compact ? 'py-2.5' : 'py-3'} text-base font-bold text-[#141006] transition hover:brightness-110 active:brightness-95 disabled:cursor-progress disabled:opacity-70`}>
        {busy ? t('Agree.saving') : t('Agree.agree')}
      </button>
      <div className="-mt-1 flex flex-col items-center gap-2">
        {/* Always in the page (empty until needed) so the alert is announced when its words appear. */}
        <p id="conduct-agree-error" role="alert" className="text-sm font-semibold text-[var(--kc-red)]">{missing ? t('Agree.tickFirst') : ''}</p>
        {errors.length > 0 && <ErrorList errors={errors} />}
        <p className="text-xs text-[var(--kc-muted)]">{t('Agree.versionNote', { version: currentConduct().version })}</p>
      </div>
    </form>
  );
}
