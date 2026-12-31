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
 * Accessible: four dashes (decorative) and "Step X of 4" in a polite live region, so moving card to card is announced;
 * Back and Next are real buttons; each move puts focus on the new card's heading; "Read the full Code" is on every card;
 * the slide-in is skipped under prefers-reduced-motion (.kc-step-in in styles.css). Every card has a heading at the
 * card-title level, under the header bar's heading (KC-007), so the outline stays whole.
 * The owner's colours are the single card's (KC_COLOURS), scoped to this screen.
 *
 * Listen (owner approval, Dec 20, 2026): each card has a small "Listen" button that plays the owner's own recorded voice
 * reading that card, and a "Read transcript" toggle with the recording's exact words (the files in public/audio/kindness,
 * see CARD_AUDIO). One shared <audio preload="none">: nothing loads until Listen is pressed, nothing plays by itself.
 * The button is a toggle (aria-pressed); its name is only its visible word, Listen or Pause, in the member's language
 * (owner, Dec 20, 2026: no other label). Back, Next, Agree, leaving the card or the screen closing stops it. If the file can't load or play, that
 * card's button goes away quietly (focus moves to the card's heading); Agree never depends on it. The recordings are in
 * English for now (per-language recordings are planned). The card words are the same in Versions 1 and 2, so the
 * recordings serve both; card 1's recording is the welcome, so a member re-agreeing to an updated Code (the "We've
 * updated the Kindness Code" intro) doesn't get card 1's button or transcript. Nothing here animates, so reduced motion
 * has nothing to skip.
 *
 * KC-007 (owner mockups, Dec 21, 2026): the cards are restyled inside the same module and switch. Every card has a header
 * bar (a gold clapperboard and "Before you join", the screen's heading, where focus starts; no close button, as agreeing
 * is still the only way on), a dark body with a warm gradient and a decorative diagonal film strip (aria-hidden, hidden
 * on phones, behind the words), and a footer (Back, four dashes and "X of 4", the gold Next). Card 1: the gold eyebrow
 * "Indie Film Collective" (stays in English), the title in two lines ("Kindness Code" in gold italic), the new subtitle,
 * "Read the full Code", then Listen and Read transcript; its old eyebrow, subtitle, "where" line and intro line are
 * replaced (owner approved the new wording). Card 2: "The Collective Kindness Code" as the eyebrow, "What we stand for"
 * with "stand for" in gold italic, the four values in a 2x2 grid (one column on phones). Cards 2 to 4 end with a divider,
 * "Read the full Code" on the left and Listen on the right. Cards 3 and 4 keep their words and order. The "Step X of 4"
 * live region is now visually hidden (the footer's "X of 4" is what shows). The Listen pill shows a headphones mark
 * (a pause mark while playing); its name is still only Listen or Pause.
 *
 * KC-007, card 4 (owner mockup): the eyebrow, "We look out for each other." (the heading, "each other." in gold italic),
 * the mockup's report line, the link and Listen row, then an inset panel with the mockup's note, the ONE tick box and
 * "Version N · If the Code changes..." (the current version). Agree sits in the footer (submit for the same form via its
 * form attribute) and posts currentConduct().version through the same useConductAgreement as the single card. The link
 * on the four cards says "Read the full code" (lowercase, owner's mockups); the single card keeps "Read the full Code".
  *
 * KC-008 (the owner's final mockups, Dec 21, 2026: kc1v2, kc2v2, kc3v2 with the 5 + 5 list, kc4v2). Same module and switch.
 * Each card is a photo card: the owner's own photo (public/kindness, stand-ins until the originals come) darkened behind
 * the words, the language picker at the top right (only while Languages is on; no close button, as agreeing is still the
 * only way on), no header bar. Card 1: the eyebrow, "The Collective / Kindness Code" (the heading that takes focus) and
 * the two v2 paragraphs. Card 2: the four values with coloured icons (heart pink, rings gold, scales green, speech heart
 * purple). Card 3: "Dos and Don'ts" with 5 Dos (green ticked boxes) and 5 Don'ts (red prohibition marks), two columns
 * on a computer, stacked on a phone. Card 4: the v2 report line, the panel (note, the ONE tick box, the real version
 * line), then the link and Listen. Every card: a divider (cards 1 to 3), "Read the full code" on the left and the Listen
 * pill on the right; "Read transcript" is gone. The footer: Back, four dashes and "n of 4 · 1 min read" ("4 of 4" on
 * card 4; on a phone the words sit above the dashes), the gold "Continue" on cards 1 to 3. Card 4's button is
 * "Agree & Join" for a member agreeing for the first time (joining) and "Agree" for a member asked again because the Code
 * changed (updated); it is disabled until the box is ticked. The recordings still read the KC-004 wording (re-recording
 * is the owner's, later).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { CONDUCT_PATH, currentConduct } from '@/core/conduct';
import { useT } from '@/core/i18n';
import { ErrorList, QuietBoundary, useDir } from '@/design-system';
import { LanguagePicker } from '@/features/languages/LanguagePicker';
import { HEADING, KC_COLOURS, TITLE_FONT, useConductAgreement, VALUE_KEYS, ValueIcon, type Level } from './KindnessCard';

const TOTAL = 4;
/** The id suffix of each card's heading (the one that takes focus). Card 1's is "intro", where the pop-up puts focus. */
const HEADING_IDS = ['intro', 'values', 'dos', 'look'] as const;
/** Card 3's five Dos and five Don'ts (owner, Dec 21, 2026: 5 + 5; the conduct namespace, Steps.do and Steps.dont). */
export const STEP_DO_KEYS = ['respect', 'feedback', 'credit', 'writing', 'safety'] as const;
export const STEP_DONT_KEYS = ['harass', 'pressure', 'share', 'promise', 'scams'] as const;
/** The values' icon colours on card 2 (owner's mockup): heart pink, rings gold, scales green, speech heart purple. */
const VALUE_COLOUR = { kindness: '#f2899a', collaboration: '#f0b23c', fairness: '#7fd4b0', honesty: '#b48ef0' } as const;
/** Each card's photo (the owner's own photos; stand-ins until the originals come). */
/** The room left above each card's words for the photo (the mockups: most on card 1, least on cards 3 and 4). */
const TOP_SPACE = ['pt-12 sm:pt-28', 'pt-8 sm:pt-20', 'pt-1 sm:pt-16', 'pt-6 sm:pt-12'];
const PHOTOS = ['/kindness/kindness-on-set.webp', '/kindness/kindness-crew.webp', '/kindness/kindness-on-set.webp', '/kindness/kindness-crew.webp'];

/**
 * Each card's recording, in public/audio/kindness. The "-v2" is the recording's own version: when a card's words change,
 * add new files with the next number (never overwrite one), so no browser or cache keeps playing the old words.
 * KC-009 (owner's picks 1A 2A 3A 4A, Dec 22, 2026): v2 is the new English recording of the current card words; the v1
 * files stay beside them.
 */
const AUDIO_DIR = '/audio/kindness';
const AUDIO_VERSION = 'v2';
export const CARD_AUDIO = [1, 2, 3, 4].map((n) => ({
  src: `${AUDIO_DIR}/kindness-card-${n}-${AUDIO_VERSION}.mp3`,
  transcript: `${AUDIO_DIR}/kindness-card-${n}-${AUDIO_VERSION}.txt`,
}));

/** Small line icons (decorative, aria-hidden; each control has its own name). */
function LineIcon({ d, className = 'size-4', strokeWidth = 1.8 }: { d: React.ReactNode; className?: string; strokeWidth?: number }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className} ${d === ICON.right || d === ICON.left ? 'rtl:-scale-x-100' : ''}`}>{d}</svg>
  );
}
const ICON = {
  headphones: <><path d="M4 16v-4a8 8 0 0 1 16 0v4" /><rect x="3" y="14" width="4.5" height="6.5" rx="1.6" /><rect x="16.5" y="14" width="4.5" height="6.5" rx="1.6" /></>,
  pause: <><path d="M9 5v14M15 5v14" /></>,
  right: <><path d="M4.5 12h15M13.5 6l6 6-6 6" /></>,
  left: <><path d="M19.5 12h-15M10.5 6l-6 6 6 6" /></>,
  checkBox: <><rect x="3.5" y="3.5" width="17" height="17" rx="2" /><path d="m7.5 12.5 3 3 6-7" /></>,
  prohibit: <><circle cx="12" cy="12" r="9" /><path d="M8.8 15.2 15.2 8.8" /></>,
};

/** The card titles: a serif, the second part in gold italic. */
const CARD_TITLE: React.CSSProperties = { fontFamily: TITLE_FONT.fontFamily, fontWeight: 450, lineHeight: 1.08, letterSpacing: '-0.01em' };
/** Over the photo: dark enough everywhere for the words (contrast), a little lighter at the top where the faces are. */
const shade = (rtl: boolean) => `linear-gradient(180deg, rgba(16,15,18,0.42) 0%, rgba(16,15,18,0.66) 30%, rgba(16,15,18,0.80) 62%, rgba(16,15,18,0.90) 100%), linear-gradient(${rtl ? 270 : 90}deg, rgba(16,15,18,0.45) 0%, rgba(16,15,18,0.10) 70%)`;

export function KindnessSteps({ titleId, level = 2, updated = false, onFullCode, onAgreed }: {
  titleId: string;
  level?: Level;
  /** The member agreed to an older version: card 1 says the Code was updated (KC-002), and card 4's button is Agree. */
  updated?: boolean;
  /** Called when "Read the full code" is followed (the pop-up uses it to let the page through). */
  onFullCode?: () => void;
  /** Runs once the agreement is saved. */
  onAgreed: () => void;
}) {
  const { t } = useT('conduct');
  const rtl = useDir() === 'rtl';
  const [step, setStep] = useState(0);
  const moved = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const [Heading, Sub] = HEADING[level];
  const headingId = (i: number) => `${titleId}-${HEADING_IDS[i]}`;

  // After Back or Continue (not on first show: the pop-up puts focus on card 1's heading itself), the new card's heading
  // takes focus and the screen goes back to its top.
  useEffect(() => {
    if (!moved.current) return;
    root.current?.scrollIntoView?.({ block: 'start' });
    document.getElementById(headingId(step))?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // Listen: one shared audio element; which card's recording is loaded; whether it plays; the cards whose file failed.
  const audio = useRef<HTMLAudioElement>(null);
  const loadedCard = useRef<number | null>(null);
  const listenButton = useRef<HTMLButtonElement>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState<ReadonlySet<number>>(new Set());
  const stop = useCallback(() => {
    const a = audio.current;
    if (!a) return;
    if (!a.paused) a.pause();
    if (loadedCard.current !== null) { try { a.currentTime = 0; } catch { /* not loaded yet */ } }
    setPlaying(false);
  }, []);
  const fail = (card: number) => {
    const hadFocus = document.activeElement === listenButton.current;
    setFailed((f) => new Set(f).add(card));
    setPlaying(false);
    if (hadFocus) document.getElementById(headingId(card))?.focus({ preventScroll: true });
  };
  const listen = () => {
    const a = audio.current;
    if (!a) return;
    if (playing) { a.pause(); return; }
    if (loadedCard.current !== step) { a.src = CARD_AUDIO[step]!.src; loadedCard.current = step; }
    const card = step;
    // A play() refused for any reason but an interruption (Back, Continue, Pause pressed while it starts) is a failure.
    const started = a.play() as Promise<void> | undefined;
    started?.catch?.((e: unknown) => { if ((e as { name?: string })?.name !== 'AbortError') fail(card); });
  };
  // Leaving a card (any way) stops the recording; so does the screen closing.
  useEffect(() => { stop(); }, [step, stop]);
  useEffect(() => {
    const a = audio.current;
    return () => { if (a && !a.paused) a.pause(); };
  }, []);
  // Card 1's recording is the welcome; a member re-agreeing sees the "updated" note instead, so it isn't offered then.
  const canListen = !(step === 0 && updated) && !failed.has(step);

  // The agreement on card 4 (the same state and save as the single card's, KindnessCard's useConductAgreement).
  const agreement = useConductAgreement(onAgreed);
  const agreeFormId = `${titleId}-agree`;

  const go = (n: number) => { stop(); moved.current = true; setStep(n); };

  // The footer's progress: four dashes (done and current ones gold) and "n of 4 · 1 min read" ("4 of 4" on the last card);
  // decorative, as the live "Step n of 4" says it. On a phone the words sit above the dashes,
  // and break before the dot where a language needs the room, so Continue stays inside the card. Under 380 px
  // (small phones, a closed Samsung Fold) the row is tighter and the reading time may break too.
  const progress = (
    <div className="flex flex-col-reverse items-center gap-1.5 sm:flex-row sm:gap-4">
      <ol aria-hidden="true" className="flex gap-1.5 max-[23.7rem]:gap-1 sm:gap-2">
        {Array.from({ length: TOTAL }, (_, i) => (
          <li key={i} className={`h-[3px] w-4 rounded-full max-[23.7rem]:w-3 sm:h-1 sm:w-6 ${i === step || (step === TOTAL - 1) ? 'bg-[var(--kc-gold)]' : 'bg-white/20'}`} />
        ))}
      </ol>
      <span aria-hidden="true" className="text-center text-xs text-[var(--kc-muted)] sm:whitespace-nowrap sm:text-sm">
        <span className="whitespace-nowrap">{t('Steps.count', { step: step + 1, total: TOTAL })}</span>
        {step < TOTAL - 1 && <>{' '}<span className="whitespace-nowrap max-[23.7rem]:inline-block max-[23.7rem]:whitespace-normal">· {t('Steps.readTime')}</span></>}
      </span>
    </div>
  );

  const eyebrow = 'text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--kc-gold)] sm:text-[13px]';
  const titleSize = 'text-[2.3rem] sm:text-[3.4rem]';
  const fullCode = (
    <Link to={CONDUCT_PATH} onClick={onFullCode}
      className="inline-flex items-center gap-2 whitespace-nowrap text-[15px] font-bold text-[var(--kc-gold)] underline-offset-4 hover:underline focus-visible:underline sm:text-base">
      {t('Steps.fullCode')}<LineIcon d={ICON.right} />
    </Link>
  );
  // "Read the full code" on the left, the Listen pill on the right.
  const linkRow = (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5">
      {fullCode}
      {canListen && (
        <button ref={listenButton} type="button" onClick={listen} aria-pressed={playing}
          className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-white/20 bg-black/30 px-4 py-2 text-[15px] font-bold text-[var(--kc-text)] transition-colors hover:border-[var(--kc-gold)] aria-pressed:border-[var(--kc-gold)] sm:px-5 sm:py-2.5 sm:text-base">
          <LineIcon d={playing ? ICON.pause : ICON.headphones} className="size-[18px]" />
          {playing ? t('Listen.pause') : t('Listen.listen')}
        </button>
      )}
    </div>
  );
  const dividedRow = <div className="mt-5 border-t border-white/15 pt-4 sm:mt-7 sm:pt-6">{linkRow}</div>;
  const isLast = step === TOTAL - 1;

  return (
    <div ref={root} data-theme="dark" style={KC_COLOURS} data-step={step + 1}
      className="kc-screen kc-steps relative isolate scroll-mt-3 overflow-hidden rounded-[22px] border border-white/10 bg-[#121115] text-[var(--kc-text)] shadow-2xl">
      {/* The card's photo (decorative) and the shade that keeps the words readable over it. */}
      <img src={PHOTOS[step]} alt="" aria-hidden="true" decoding="async" data-testid="kc-photo"
        className="pointer-events-none absolute inset-0 -z-20 size-full object-cover object-top" style={{ filter: 'sepia(0.85) saturate(0.95) brightness(0.7)' }} />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10" style={{ background: shade(rtl) }} />
      {/* "Step n of 4", read aloud on every move; the dashes and "n of 4" in the footer are what shows. */}
      <p aria-live="polite" aria-atomic="true" className="sr-only">{t('Steps.progress', { step: step + 1, total: TOTAL })}</p>

      {/* The language picker at the top right (only while Languages is on). What is still in English is said on the last card,
          where members agree: on the others the words must fit one phone screen. No close button: agreeing is the only way on. */}
      <div className="flex min-h-[3.25rem] justify-end px-5 pt-4 sm:min-h-[4.5rem] sm:px-11 sm:pt-6">
        <QuietBoundary name="KindnessLanguage"><LanguagePicker variant="card" englishNote={isLast} /></QuietBoundary>
      </div>

      {/* The one audio element for every card's recording: nothing loads before Listen, nothing plays by itself. */}
      <audio ref={audio} preload="none" className="hidden" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)} onError={() => { if (loadedCard.current !== null) fail(loadedCard.current); }} />

      <section key={step} aria-labelledby={headingId(step)} className={`kc-card kc-step-in px-6 pb-6 sm:px-12 sm:pb-8 ${TOP_SPACE[step]}`}>
        {step === 0 && (
          <>
            <p className={eyebrow} lang="en">{t('Steps.eyebrow')}</p>
            <Heading id={headingId(0)} tabIndex={-1} lang="en" className={`mt-3 outline-none sm:mt-4 ${titleSize}`} style={CARD_TITLE}>
              <span id={titleId} className="block text-[var(--kc-text)]">{t('names.cardTitleTop')}</span>{' '}
              <span className="block italic text-[var(--kc-gold)]">{t('names.cardTitleBottom')}</span>
            </Heading>
            {updated && (
              <div className="mt-4 rounded-xl border border-[var(--kc-gold)]/60 bg-black/35 px-4 py-3 sm:mt-5">
                <p className="text-[15px] font-bold">{t('Agree.updatedHeading')}</p>
                <p className="mt-1 text-[14.5px] leading-relaxed text-[var(--kc-muted)]">{t('Agree.updatedIntro', { version: currentConduct().version })}</p>
              </div>
            )}
            <p id={`${titleId}-introline`} className="mt-4 max-w-[44rem] text-[15px] leading-relaxed sm:mt-6 sm:text-[17px]">{t('Steps.body1')}</p>
            <p className="mt-3 max-w-[48rem] text-[15px] leading-relaxed sm:mt-4 sm:text-[17px]">{t('Steps.body2')}</p>
            {dividedRow}
          </>
        )}

        {step === 1 && (
          <>
            <p className={eyebrow} lang="en">{t('names.conduct')}</p>
            <Heading id={headingId(1)} tabIndex={-1} className={`mt-2.5 outline-none sm:mt-3 ${titleSize}`} style={CARD_TITLE}>
              <span className="text-[var(--kc-text)]">{t('Steps.valuesTitleTop')}</span>{' '}
              <span className="italic text-[var(--kc-gold)]">{t('Steps.valuesTitleBottom')}</span>
            </Heading>
            <ul aria-labelledby={headingId(1)} className="mt-5 grid gap-x-12 gap-y-4 sm:mt-7 sm:grid-cols-2 sm:gap-y-6">
              {VALUE_KEYS.map((k) => (
                <li key={k} className="flex gap-3.5">
                  <span style={{ color: VALUE_COLOUR[k] }}><ValueIcon name={k} className="mt-0.5 size-[22px] shrink-0" /></span>
                  <span>
                    <strong className="block text-base font-bold sm:text-[17px]">{t(`Card.values.${k}.name`)}</strong>
                    <span className="mt-1 block text-[14.5px] leading-relaxed text-[var(--kc-text)]/85 sm:text-base">{t(`Card.values.${k}.text`)}</span>
                  </span>
                </li>
              ))}
            </ul>
            {dividedRow}
          </>
        )}

        {/* Dos and Don'ts: two columns on a computer, stacked on a phone. */}
        {step === 2 && (
          <>
            <p className={eyebrow} lang="en">{t('names.conduct')}</p>
            <Heading id={headingId(2)} tabIndex={-1} className={`mt-2.5 outline-none sm:mt-3 ${titleSize}`} style={CARD_TITLE}>
              <span className="text-[var(--kc-text)]">{t('Steps.dosTitleTop')}</span>{' '}
              <span className="italic text-[var(--kc-gold)]">{t('Steps.dosTitleBottom')}</span>
            </Heading>
            <div className="mt-4 grid gap-x-10 gap-y-4 sm:mt-7 sm:grid-cols-2 sm:gap-y-5">
              {([['do', STEP_DO_KEYS, '#7fd4b0', ICON.checkBox], ['dont', STEP_DONT_KEYS, '#f08a7a', ICON.prohibit]] as const).map(([side, keys, colour, icon]) => (
                <div key={side}>
                  <Sub id={`${titleId}-${side}`} className="text-[17px] font-bold sm:text-lg">{t(side === 'do' ? 'Steps.doTitle' : 'Steps.dontTitle')}</Sub>
                  <ul aria-labelledby={`${titleId}-${side}`} className="mt-2 flex flex-col gap-2 sm:mt-3 sm:gap-3.5">
                    {keys.map((k) => (
                      <li key={k} className="flex gap-3 text-[15px] leading-snug sm:text-base">
                        <span className="pt-px" style={{ color: colour }}><LineIcon d={icon} className="size-[18px] sm:size-5" strokeWidth={1.7} /></span>
                        <span>{t(`Steps.${side}.${k}`)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            {dividedRow}
          </>
        )}

        {/* Card 4: the report line, then the agreement panel (the note, the ONE tick box, the version line), then the link
            and Listen. The button is in the footer (the same form, through its form attribute). */}
        {isLast && (
          <>
            <p className={eyebrow} lang="en">{t('names.conduct')}</p>
            <Heading id={headingId(3)} tabIndex={-1} className={`mt-2.5 outline-none sm:mt-3 ${titleSize}`} style={CARD_TITLE}>
              <span className="text-[var(--kc-text)]">{t('Steps.lookTitleTop')}</span>{' '}
              <span className="italic text-[var(--kc-gold)]">{t('Steps.lookTitleBottom')}</span>
            </Heading>
            <p className="mt-3 max-w-[40rem] text-[15px] leading-relaxed sm:mt-4 sm:text-base">{t('Steps.lookBody')}</p>
            {/* Pressing the button stops the recording (the form's submit, caught on its way up). */}
            <div className="mt-5 sm:mt-7" onSubmitCapture={stop}>
              <form id={agreeFormId} onSubmit={agreement.agree} noValidate
                className="rounded-2xl border border-white/10 bg-[#141317]/80 px-4 py-4 sm:px-6 sm:py-5">
                <p className="text-[14.5px] leading-relaxed sm:text-[15px]">{t('Steps.agreeNote')}</p>
                <div className="mt-3 flex items-start gap-3 sm:mt-4">
                  <input ref={agreement.box} id="conduct-agree" type="checkbox" checked={agreement.ticked}
                    onChange={(e) => agreement.setTicked(e.target.checked)} aria-invalid={agreement.missing || undefined}
                    aria-describedby="conduct-agree-version conduct-agree-error" className="mt-0.5 size-5 shrink-0 accent-[var(--kc-gold)]" />
                  <span>
                    <label htmlFor="conduct-agree" className="block text-[15px] font-bold leading-snug sm:text-base">{t('Agree.checkbox')}</label>
                    <span id="conduct-agree-version" className="mt-1.5 block text-xs text-[var(--kc-muted)] sm:text-[13px]">{t('Steps.versionNote', { version: currentConduct().version })}</span>
                  </span>
                </div>
                {/* Always in the page (empty until needed) so the alert is announced when its words appear. */}
                <p id="conduct-agree-error" role="alert" className="mt-2 text-sm font-semibold text-[var(--kc-red)] empty:mt-0">{agreement.missing ? t('Agree.tickFirst') : ''}</p>
                {agreement.errors.length > 0 && <ErrorList errors={agreement.errors} />}
              </form>
            </div>
            <div className="mt-5 sm:mt-7">{linkRow}</div>
          </>
        )}
      </section>

      {/* The footer: Back on the left, the dashes and "n of 4" in the middle, Continue (or the agree button) on the right.
          The agree words are long in some languages: on a phone they take two lines rather than run off the card. */}
      <div className={`grid ${isLast ? 'grid-cols-[auto_1fr_auto] sm:grid-cols-[1fr_auto_1fr]' : 'grid-cols-[1fr_auto_1fr]'} items-center gap-2 border-t border-white/15 bg-black/25 px-5 py-4 max-[23.7rem]:px-4 sm:gap-3 sm:px-11 sm:py-6`}>
        <div className="flex">
          {step > 0 && (
            <button type="button" onClick={() => go(step - 1)}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg py-2 pe-2 max-[23.7rem]:pe-0 text-[15px] font-bold transition-colors hover:text-[var(--kc-gold)] sm:gap-2.5 sm:text-lg">
              <LineIcon d={ICON.left} className="size-[18px]" />{t('Steps.back')}
            </button>
          )}
        </div>
        {progress}
        <div className="flex justify-end">
          {isLast ? (
            <button type="submit" form={agreeFormId} disabled={!agreement.ticked || agreement.busy}
              className="inline-flex items-center gap-2.5 rounded-xl text-start sm:whitespace-nowrap bg-[var(--kc-gold)] px-4 py-3 text-[15px] max-[23.7rem]:gap-2 max-[23.7rem]:px-3 font-bold text-[#141006] transition hover:brightness-110 active:brightness-95 disabled:cursor-not-allowed disabled:opacity-55 sm:px-7 sm:py-3.5 sm:text-lg">
              {agreement.busy ? t('Agree.saving') : <>{t(updated ? 'Agree.agree' : 'Steps.agreeJoin')}<LineIcon d={ICON.right} className="size-[18px]" /></>}
            </button>
          ) : (
            <button type="button" onClick={() => go(step + 1)}
              className="inline-flex items-center gap-2.5 whitespace-nowrap rounded-xl bg-[var(--kc-gold)] px-4 py-3 text-[15px] max-[23.7rem]:gap-2 max-[23.7rem]:px-3 font-bold text-[#141006] transition hover:brightness-110 active:brightness-95 sm:px-7 sm:py-3.5 sm:text-lg">
              {t('Steps.continue')}<LineIcon d={ICON.right} className="size-[18px]" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
