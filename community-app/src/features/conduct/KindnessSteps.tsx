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
 *
 * Listen (owner approval, Dec 20, 2026): each card has a small "Listen" button that plays the owner's own recorded voice
 * reading that card, and a "Read transcript" toggle with the recording's exact words (the files in public/audio/kindness,
 * see CARD_AUDIO). One shared <audio preload="none">: nothing loads until Listen is pressed, nothing plays by itself.
 * The button is a toggle (aria-pressed; its visible word is Listen or Pause; its name is "Listen to this card read by
 * Joseph"). Back, Next, Agree, leaving the card or the screen closing stops it. If the file can't load or play, that
 * card's button goes away quietly (focus moves to the card's heading); Agree never depends on it. The recordings are in
 * English in every language (the es/fr/pt words say so). The card words are the same in Versions 1 and 2, so the
 * recordings serve both; card 1's recording is the welcome, so a member re-agreeing to an updated Code (the "We've
 * updated the Kindness Code" intro) doesn't get card 1's button or transcript. Nothing here animates, so reduced motion
 * has nothing to skip.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { CONDUCT_PATH, currentConduct } from '@/core/conduct';
import { useT } from '@/core/i18n';
import { DO_KEYS, DONT_KEYS, HEADING, KC_COLOURS, KindnessAgreement, TITLE_FONT, VALUE_KEYS, ValueIcon, type Level } from './KindnessCard';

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

/** The play and pause marks on the Listen button (decorative; the button has its own name). */
function PlayIcon({ playing }: { playing: boolean }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 16 16" className="size-3.5 shrink-0" fill="currentColor">
      {playing ? <><rect x="3.5" y="2.5" width="3" height="11" rx="0.8" /><rect x="9.5" y="2.5" width="3" height="11" rx="0.8" /></> : <path d="M4.5 2.6v10.8a.6.6 0 0 0 .9.5l8.4-5.4a.6.6 0 0 0 0-1L5.4 2.1a.6.6 0 0 0-.9.5z" />}
    </svg>
  );
}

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

  const go = (n: number) => { stop(); moved.current = true; setStep(n); };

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

      {/* The one audio element for every card's recording: nothing loads before Listen, nothing plays by itself. */}
      <audio ref={audio} preload="none" className="hidden" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)} onError={() => { if (loadedCard.current !== null) fail(loadedCard.current); }} />

      <section key={step} aria-labelledby={headingId(step)}
        className="kc-card kc-step-in rounded-2xl border border-[var(--kc-line)] border-t-[3px] border-t-[var(--kc-gold)] bg-[var(--kc-card)] px-4 pb-4 pt-4 shadow-2xl sm:px-11 sm:pb-6 sm:pt-6">
        {hasAudio && (
          <div className="mb-3 sm:mb-4">
            <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
              {canListen && (
                <button ref={listenButton} type="button" onClick={listen} aria-pressed={playing} aria-label={t('Listen.label')}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--kc-gold)] px-3 py-1 text-[13px] font-semibold text-[var(--kc-gold)] transition-colors hover:bg-[var(--kc-gold)]/10 aria-pressed:bg-[var(--kc-gold)]/15">
                  <PlayIcon playing={playing} />{playing ? t('Listen.pause') : t('Listen.listen')}
                </button>
              )}
              <button type="button" onClick={toggleTranscript} aria-expanded={openTranscript} aria-controls={transcriptId}
                className="whitespace-nowrap text-[13px] font-semibold text-[var(--kc-muted)] underline underline-offset-4 hover:text-[var(--kc-text)]">
                {t('Listen.transcript')}
              </button>
            </div>
            <div id={transcriptId} hidden={!openTranscript} lang="en"
              className="mt-2 whitespace-pre-line rounded-lg border border-[var(--kc-line)] bg-white/[0.02] px-3 py-2.5 text-start text-[13.5px] leading-relaxed text-[var(--kc-muted)]">
              {openTranscript && (transcript?.state === 'ok' ? transcript.text
                : transcript?.state === 'failed' ? <a href={CARD_AUDIO[step]!.transcript} target="_blank" rel="noopener" className="font-semibold text-[var(--kc-gold)] underline underline-offset-4">{t('Listen.transcript')}</a>
                : <span aria-hidden>…</span>)}
            </div>
          </div>
        )}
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
            {/* Pressing Agree stops the recording (the form's submit, caught on its way up). */}
            <div className="pt-3 sm:pt-5" onSubmitCapture={stop}>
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
