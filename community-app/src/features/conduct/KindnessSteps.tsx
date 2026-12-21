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
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { CONDUCT_PATH, currentConduct } from '@/core/conduct';
import { useT } from '@/core/i18n';
import { ErrorList } from '@/design-system';
import { DO_KEYS, DONT_KEYS, HEADING, KC_COLOURS, TITLE_FONT, useConductAgreement, VALUE_KEYS, ValueIcon, type Level } from './KindnessCard';

const TOTAL = 4;
/** The id suffix of each card's heading (the one that takes focus). Card 1's is the intro heading, as on the single card. */
const HEADING_IDS = ['intro', 'values', 'do', 'look'] as const;

/**
 * Each card's recording and its exact transcript, in public/audio/kindness. The "-v1" is the recording's own version:
 * when a card's words change, add new files with the next number (never overwrite one), so no browser or cache keeps
 * playing the old words, and point this at them.
 */
const AUDIO_DIR = '/audio/kindness';
const AUDIO_VERSION = 'v1';
export const CARD_AUDIO = [1, 2, 3, 4].map((n) => ({
  src: `${AUDIO_DIR}/kindness-card-${n}-${AUDIO_VERSION}.mp3`,
  transcript: `${AUDIO_DIR}/kindness-card-${n}-${AUDIO_VERSION}.txt`,
}));

/** Small line icons for the redesigned cards (KC-007; decorative, aria-hidden; each control has its own name). */
function LineIcon({ d, className = 'size-4' }: { d: React.ReactNode; className?: string }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}>{d}</svg>
  );
}
const ICON = {
  clapper: <><path d="M3.5 10h17v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19z" /><path d="M3.3 10 19.4 5.6l-.8-3L2.5 7z" /><path d="m7.6 4.6 2.3 3.6M12.5 3.3l2.3 3.6" /><path d="M3.5 14h17" /></>,
  headphones: <><path d="M4 16v-4a8 8 0 0 1 16 0v4" /><rect x="3" y="14" width="4.5" height="6.5" rx="1.6" /><rect x="16.5" y="14" width="4.5" height="6.5" rx="1.6" /></>,
  pause: <><path d="M9 5v14M15 5v14" /></>,
  right: <><path d="M4.5 12h15M13.5 6l6 6-6 6" /></>,
  left: <><path d="M19.5 12h-15M10.5 6l-6 6 6 6" /></>,
};

/**
 * The large diagonal film strip behind card 1 (and a smaller one at the top of cards 2 to 4): decorative, aria-hidden,
 * behind the words (the words sit above it), faded at both ends, and hidden on phones so it never sits under text.
 */
function FilmStrip({ id, small = false }: { id: string; small?: boolean }) {
  const frames = 6;
  const h = frames * 100;
  return (
    <svg aria-hidden="true" focusable="false" viewBox={`0 0 110 ${h}`}
      className={`pointer-events-none absolute hidden sm:block ${small ? '-top-24 right-6 h-[300px] rotate-[32deg] opacity-60' : '-top-36 right-[-1.5rem] h-[640px] rotate-[26deg] opacity-90'}`}>
      <defs>
        <linearGradient id={`${id}-fade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity={small ? 0.9 : 0} /><stop offset="0.25" stopColor="#fff" stopOpacity="1" />
          <stop offset="0.7" stopColor="#fff" stopOpacity="0.8" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id={`${id}-mask`}><rect width="110" height={h} fill={`url(#${id}-fade)`} /></mask>
      </defs>
      <g mask={`url(#${id}-mask)`}>
        <rect x="0" y="0" width="110" height={h} rx="4" fill="#f0b23c" fillOpacity="0.28" />
        {Array.from({ length: frames }, (_, i) => (
          <rect key={`f${i}`} x="20" y={i * 100 + 8} width="70" height="84" rx="2" fill="#141318" fillOpacity="0.92" />
        ))}
        {Array.from({ length: frames * 5 }, (_, i) => (
          <g key={`h${i}`} fill="#141318" fillOpacity="0.95">
            <rect x="5" y={i * 20 + 6} width="8" height="9" rx="1.5" /><rect x="97" y={i * 20 + 6} width="8" height="9" rx="1.5" />
          </g>
        ))}
      </g>
    </svg>
  );
}

/** The card titles (KC-007 mockup): a light serif, the second part in gold italic. */
const CARD_TITLE: React.CSSProperties = { fontFamily: TITLE_FONT.fontFamily, fontWeight: 450, lineHeight: 1.06, letterSpacing: '-0.01em' };
const BODY_GROUND = 'radial-gradient(120% 90% at 88% 12%, rgba(240,178,60,0.09), transparent 55%), linear-gradient(180deg, #17161b 0%, #121115 100%)';

type Transcript = { state: 'loading' } | { state: 'ok'; text: string } | { state: 'failed' };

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

  // Listen: one shared audio element; which card's recording is loaded; whether it plays; the cards whose file failed.
  const audio = useRef<HTMLAudioElement>(null);
  const loadedCard = useRef<number | null>(null);
  const listenButton = useRef<HTMLButtonElement>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState<ReadonlySet<number>>(new Set());
  const [openTranscript, setOpenTranscript] = useState(false);
  const [transcripts, setTranscripts] = useState<Record<number, Transcript>>({});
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
    // A play() refused for any reason but an interruption (Back, Next, Pause pressed while it starts) counts as a failure.
    const started = a.play() as Promise<void> | undefined;
    started?.catch?.((e: unknown) => { if ((e as { name?: string })?.name !== 'AbortError') fail(card); });
  };
  // Leaving a card (any way) stops the recording and closes its transcript; so does the screen closing.
  useEffect(() => { stop(); setOpenTranscript(false); }, [step, stop]);
  useEffect(() => {
    const a = audio.current;
    return () => { if (a && !a.paused) a.pause(); };
  }, []);
  const toggleTranscript = () => {
    const open = !openTranscript;
    setOpenTranscript(open);
    if (!open || transcripts[step]) return;
    const card = step;
    setTranscripts((m) => ({ ...m, [card]: { state: 'loading' } }));
    fetch(CARD_AUDIO[card]!.transcript)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((text) => setTranscripts((m) => ({ ...m, [card]: { state: 'ok', text: text.trim() } })))
      .catch(() => setTranscripts((m) => ({ ...m, [card]: { state: 'failed' } })));
  };
  // Card 1's recording is the welcome; a member re-agreeing sees the "updated" intro instead, so it isn't offered then.
  const hasAudio = !(step === 0 && updated);
  const canListen = hasAudio && !failed.has(step);
  const transcript = transcripts[step];
  const transcriptId = `${titleId}-transcript`;

  // The agreement on card 4 (the same state and save as the single card's, KindnessCard's useConductAgreement).
  const agreement = useConductAgreement(onAgreed);
  const agreeFormId = `${titleId}-agree`;

  const go = (n: number) => { stop(); moved.current = true; setStep(n); };

  // The footer's progress: four short dashes (the done and current ones gold) and "X of 4"; decorative, as the live
  // "Step X of 4" above says it.
  const progress = (
    <div className="flex items-center gap-3">
      <ol aria-hidden="true" className="flex gap-1.5">
        {Array.from({ length: TOTAL }, (_, i) => (
          <li key={i} className={`h-[3px] rounded-full ${i === 0 && step === 0 ? 'w-6' : 'w-5'} ${i <= step ? 'bg-[var(--kc-gold)]' : 'bg-white/15'}`} />
        ))}
      </ol>
      <span aria-hidden="true" className="whitespace-nowrap text-[13px] font-semibold text-[var(--kc-muted)]">{t('Steps.count', { step: step + 1, total: TOTAL })}</span>
    </div>
  );

  const cardHeading = 'outline-none';
  const eyebrow = 'text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--kc-gold)] sm:text-xs';

  const fullCode = (
    <Link to={CONDUCT_PATH} onClick={onFullCode}
      className="inline-flex items-center gap-2 whitespace-nowrap text-sm font-bold text-[var(--kc-gold)] underline-offset-4 hover:underline focus-visible:underline">
      {t('Steps.fullCode')}<LineIcon d={ICON.right} />
    </Link>
  );
  // Listen (a pill with the headphones mark) and Read transcript (a plain text button), the same on every card.
  const listenRow = hasAudio && (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      {canListen && (
        <button ref={listenButton} type="button" onClick={listen} aria-pressed={playing}
          className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-white/15 bg-white/[0.03] px-4 py-1.5 text-sm font-bold sm:py-2 text-[var(--kc-text)] transition-colors hover:border-[var(--kc-gold)] aria-pressed:border-[var(--kc-gold)] aria-pressed:bg-[var(--kc-gold)]/10">
          <LineIcon d={playing ? ICON.pause : ICON.headphones} className="size-[18px] text-[var(--kc-gold)]" />
          {playing ? t('Listen.pause') : t('Listen.listen')}
        </button>
      )}
      <button type="button" onClick={toggleTranscript} aria-expanded={openTranscript} aria-controls={transcriptId}
        className="whitespace-nowrap text-sm font-semibold text-[var(--kc-muted)] underline-offset-4 hover:text-[var(--kc-text)] hover:underline aria-expanded:text-[var(--kc-text)]">
        {t('Listen.transcript')}
      </button>
    </div>
  );
  const transcriptPanel = hasAudio && (
    <div id={transcriptId} hidden={!openTranscript} lang="en"
      className="mt-3 max-h-56 overflow-y-auto whitespace-pre-line rounded-lg border border-[var(--kc-line)] bg-black/20 px-3 py-2.5 text-start text-[13.5px] leading-relaxed text-[var(--kc-muted)]">
      {openTranscript && (transcript?.state === 'ok' ? transcript.text
        : transcript?.state === 'failed' ? <a href={CARD_AUDIO[step]!.transcript} target="_blank" rel="noopener" className="font-semibold text-[var(--kc-gold)] underline underline-offset-4">{t('Listen.transcript')}</a>
        : <span aria-hidden>…</span>)}
    </div>
  );
  // Cards 2 to 4: a divider, then "Read the full Code" on the left and Listen on the right (they wrap on a phone).
  const bottomRow = (
    <>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 border-t border-[var(--kc-line)] pt-3.5 sm:mt-6 sm:gap-y-3 sm:pt-5">
        {fullCode}
        {listenRow}
      </div>
      {transcriptPanel}
    </>
  );

  return (
    <div ref={root} data-theme="dark" style={KC_COLOURS} data-step={step + 1}
      className="kc-screen kc-steps scroll-mt-3 overflow-hidden rounded-2xl border border-[var(--kc-line)] bg-[var(--kc-card)] text-[var(--kc-text)] shadow-2xl">
      {/* "Step X of 4", read aloud on every move; the dashes and "X of 4" in the footer are what shows. */}
      <p aria-live="polite" aria-atomic="true" className="sr-only">{t('Steps.progress', { step: step + 1, total: TOTAL })}</p>

      {/* The header bar: the clapperboard and "Before you join" (the screen's heading, where focus starts). There is no
          close button: agreeing is the only way on (the pop-up ignores Escape), as before. */}
      <div className="flex items-center gap-3 border-b border-[var(--kc-line)] px-5 py-3.5 sm:px-8 sm:py-5">
        <LineIcon d={ICON.clapper} className="size-6 text-[var(--kc-gold)]" />
        <Intro id={headingId(0)} tabIndex={-1} className={`text-[15px] font-bold text-[var(--kc-text)] sm:text-base ${cardHeading}`}>
          {t(updated ? 'Agree.updatedHeading' : 'Steps.header')}
        </Intro>
      </div>

      {/* The one audio element for every card's recording: nothing loads before Listen, nothing plays by itself. */}
      <audio ref={audio} preload="none" className="hidden" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)} onError={() => { if (loadedCard.current !== null) fail(loadedCard.current); }} />

      <section key={step} aria-labelledby={step === 0 ? titleId : headingId(step)}
        className="kc-card kc-step-in relative isolate overflow-hidden px-5 pb-5 pt-5 sm:px-11 sm:pb-8 sm:pt-9" style={{ background: BODY_GROUND }}>
        <FilmStrip id={`${titleId}-strip`} small={step > 0} />
        <div className="relative">
          {step === 0 && (
            <div className="sm:max-w-[27rem]">
              <p className={eyebrow} lang="en">{t('Steps.eyebrow')}</p>
              <Title id={titleId} lang="en" className="mt-3 text-[2.5rem] sm:mt-4 sm:text-[3.4rem]" style={CARD_TITLE}>
                <span className="block text-[var(--kc-text)]">{t('names.cardTitleTop')}</span>{' '}
                <span className="block italic text-[var(--kc-gold)]">{t('names.cardTitleBottom')}</span>
              </Title>
              <p id={updated ? undefined : `${titleId}-introline`} className="mt-4 text-[15px] leading-relaxed text-[var(--kc-muted)] sm:mt-5 sm:text-base">{t('Steps.subtitle')}</p>
              {updated && <p id={`${titleId}-introline`} className="mt-3 text-[15px] leading-relaxed text-[var(--kc-text)]">{t('Agree.updatedIntro', { version: currentConduct().version })}</p>}
              <div className="mt-4 sm:mt-5">{fullCode}</div>
              {hasAudio && <div className="mt-5 sm:mt-7">{listenRow}{transcriptPanel}</div>}
            </div>
          )}

          {step === 1 && (
            <>
              <p className={eyebrow} lang="en">{t('names.conduct')}</p>
              <Title id={headingId(1)} tabIndex={-1} className={`mt-2.5 text-[2.1rem] sm:mt-3 sm:text-[2.75rem] ${cardHeading}`} style={CARD_TITLE}>
                <span className="text-[var(--kc-text)]">{t('Steps.valuesTitleTop')}</span>{' '}
                <span className="italic text-[var(--kc-gold)]">{t('Steps.valuesTitleBottom')}</span>
              </Title>
              <ul aria-labelledby={headingId(1)} className="mt-5 grid gap-x-12 gap-y-4 sm:mt-6 sm:grid-cols-2 sm:gap-y-6">
                {VALUE_KEYS.map((k) => (
                  <li key={k} className="flex gap-3.5">
                    <ValueIcon name={k} />
                    <span>
                      <strong className="block text-base font-bold text-[var(--kc-text)]">{t(`Card.values.${k}.name`)}</strong>
                      <span className="mt-1 block text-[14.5px] leading-relaxed text-[var(--kc-muted)] sm:text-[15px]">{t(`Card.values.${k}.text`)}</span>
                    </span>
                  </li>
                ))}
              </ul>
              {bottomRow}
            </>
          )}

          {/* We do / We don't: row n lines up with row n across the columns (subgrid); stacked and a little tighter on phones. */}
          {step === 2 && (
            <>
              <p className={`mb-4 hidden sm:block ${eyebrow}`} lang="en">{t('names.conduct')}</p>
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
              {bottomRow}
            </>
          )}

          {/* Card 4 (KC-007 mockup): the eyebrow, "We look out for each other." (the heading), the report line, the link and
              Listen row, then the agreement in an inset panel: the note, the ONE tick box, the version line. Agree is in
              the footer (the same form, through its form attribute). */}
          {step === 3 && (
            <>
              <p className={eyebrow} lang="en">{t('names.conduct')}</p>
              <Title id={headingId(3)} tabIndex={-1} className={`mt-2.5 text-[1.9rem] sm:mt-3 sm:text-[2.6rem] ${cardHeading}`} style={CARD_TITLE}>
                <span className="text-[var(--kc-text)]">{t('Steps.lookTitleTop')}</span>{' '}
                <span className="italic text-[var(--kc-gold)]">{t('Steps.lookTitleBottom')}</span>
              </Title>
              <p className="mt-3 text-[15px] leading-relaxed text-[var(--kc-muted)] sm:mt-4 sm:max-w-[36rem]">{t('Steps.lookBody')}</p>
              {bottomRow}
              {/* Pressing Agree stops the recording (the form's submit, caught on its way up). */}
              <div className="mt-4 border-t border-[var(--kc-line)] pt-4 sm:mt-5 sm:pt-5" onSubmitCapture={stop}>
                <form id={agreeFormId} onSubmit={agreement.agree} noValidate
                  className="rounded-xl border border-[var(--kc-line)] bg-white/[0.035] px-4 py-3.5 sm:px-6 sm:py-5">
                  <p className="text-[14.5px] leading-relaxed text-[var(--kc-muted)] sm:text-[15px]">{t('Steps.agreeNote')}</p>
                  <div className="mt-3 flex items-start gap-3 sm:mt-4">
                    <input ref={agreement.box} id="conduct-agree" type="checkbox" checked={agreement.ticked}
                      onChange={(e) => agreement.setTicked(e.target.checked)} aria-invalid={agreement.missing || undefined}
                      aria-describedby="conduct-agree-error" className="mt-0.5 size-5 shrink-0 accent-[var(--kc-gold)]" />
                    <span>
                      <label htmlFor="conduct-agree" className="block text-[15px] font-bold leading-snug text-[var(--kc-text)] sm:text-base">{t('Agree.checkbox')}</label>
                      <span className="mt-1.5 block text-xs text-[var(--kc-muted)]">{t('Steps.versionNote', { version: currentConduct().version })}</span>
                    </span>
                  </div>
                  {/* Always in the page (empty until needed) so the alert is announced when its words appear. */}
                  <p id="conduct-agree-error" role="alert" className="mt-2 text-sm font-semibold text-[var(--kc-red)] empty:mt-0">{agreement.missing ? t('Agree.tickFirst') : ''}</p>
                  {agreement.errors.length > 0 && <ErrorList errors={agreement.errors} />}
                </form>
              </div>
            </>
          )}
        </div>
      </section>

      {/* The footer: Back on the left, the dashes and "X of 4" (in the middle; on the left on card 1), Next on the right. */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-t border-[var(--kc-line)] px-5 py-3.5 sm:px-8 sm:py-5">
        <div className="flex">
          {step > 0 ? (
            <button type="button" onClick={() => go(step - 1)}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg py-2 pe-2 text-sm font-bold text-[var(--kc-text)] transition-colors hover:text-[var(--kc-gold)]">
              <LineIcon d={ICON.left} />{t('Steps.back')}
            </button>
          ) : progress}
        </div>
        <div>{step > 0 && progress}</div>
        <div className="flex justify-end">
          {step === TOTAL - 1 && (
            <button type="submit" form={agreeFormId} disabled={agreement.busy}
              className="inline-flex items-center whitespace-nowrap rounded-xl bg-[var(--kc-gold)] px-7 py-3 text-sm font-bold text-[#141006] transition hover:brightness-110 active:brightness-95 disabled:cursor-progress disabled:opacity-70 sm:px-9">
              {agreement.busy ? t('Agree.saving') : t('Agree.agree')}
            </button>
          )}
          {step < TOTAL - 1 && (
            <button type="button" onClick={() => go(step + 1)}
              className="inline-flex items-center gap-3 whitespace-nowrap rounded-xl bg-[var(--kc-gold)] px-5 py-3 text-sm font-bold text-[#141006] transition hover:brightness-110 active:brightness-95 sm:px-6">
              {t('Steps.next')}<LineIcon d={ICON.right} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
