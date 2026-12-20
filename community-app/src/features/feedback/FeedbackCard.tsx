/**
 * The Send Feedback card (switch feedback_card, FEEDBACK-001; owner, Dec 20, 2026). One card for a Bug, an Idea or a
 * Question, opened with the type already chosen from Help, Report a Bug and Suggest a Feature. The type buttons are the
 * sign-in page's platform buttons (owner: "use the platform buttons for this"); the chosen one is gold with a tick and
 * aria-checked. The card is the community's dark card; Send is the gold primary button, as Sign in's "Email me a code".
 * Radix Dialog gives the focus trap, Escape and the focus going back where it was. On a phone it is a sheet near full width.
 */
import * as Dialog from '@radix-ui/react-dialog';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import {
  cardContext, FEEDBACK_TYPES, feedbackCardOn, MAX_FEEDBACK_CHARS, SHOT_ACCEPT, sendFeedback, shotProblem, uploadFeedbackShot,
  useFeedbackCard, type FeedbackType,
} from '@/core/feedback/card';
import { installRecentErrors } from '@/core/feedback/recentErrors';
import { fmtNumber, useT } from '@/core/i18n';
import { Button, Icon, inputClass, fieldLabelClass, platformButtonClass, platformButtonSelectedClass } from '@/design-system';

const ICONS: Record<FeedbackType, 'bug' | 'bulb' | 'help'> = { bug: 'bug', idea: 'bulb', question: 'help' };
/** How long the thank-you stays before the card closes by itself. */
export const SUCCESS_CLOSE_MS = 2200;

/** Mounted once in the app shell: shows the card while it is open, the switch is on and someone is signed in. */
export function FeedbackCardHost() {
  const { viewer } = useViewer();
  const { open, type, hide } = useFeedbackCard();
  const on = feedbackCardOn();
  useEffect(() => { if (on) installRecentErrors(); }, [on]);
  if (!open || !on || !viewer.member) return null;
  return <FeedbackCard initialType={type} onClose={hide} />;
}

export function FeedbackCard({ initialType, onClose }: { initialType: FeedbackType; onClose: () => void }) {
  const { t } = useT('feedback');
  const { viewer } = useViewer();
  const queryClient = useQueryClient();
  const [type, setType] = useState<FeedbackType>(initialType);
  const [message, setMessage] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const pickRef = useRef<HTMLInputElement>(null);
  // Focus goes back to whatever opened the card (Radix only does this for its own Trigger).
  const returnTo = useRef<HTMLElement | null>(typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null));
  useEffect(() => () => { const el = returnTo.current; setTimeout(() => { if (el?.isConnected) el.focus(); }, 0); }, []);
  const textId = useId();
  const countId = useId();
  const hintId = useId();
  const count = [...message].length;
  const canSend = message.trim().length > 0 && count <= MAX_FEEDBACK_CHARS && !busy;

  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    // The picked file's local blob: address, its meta-characters escaped before it becomes the preview's src.
    setPreview(encodeURI(url));
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => {
    if (!sent) return;
    const timer = setTimeout(onClose, SUCCESS_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [sent, onClose]);

  const take = (f: File | null | undefined) => {
    if (!f) return;
    const problem = shotProblem(f);
    if (problem) { setErrors([t(`Card.shotProblem.${problem}`)]); return; }
    setErrors([]);
    setFile(f);
  };
  const onPaste = (e: React.ClipboardEvent) => {
    const item = [...e.clipboardData.items].find((i) => i.kind === 'file' && i.type.startsWith('image/'));
    if (!item) return;
    e.preventDefault();
    take(item.getAsFile());
  };
  const send = async () => {
    if (!canSend) return;
    setBusy(true);
    setErrors([]);
    let screenshot = null;
    if (file) {
      const up = await uploadFeedbackShot(file);
      if (!up.ok) { setBusy(false); setErrors([t('Card.uploadFailed', { error: up.errors.join(' ') })]); return; }
      screenshot = up.value;
    }
    const r = await sendFeedback(viewer, { type, message: message.trim(), screenshot, ...cardContext() });
    setBusy(false);
    if (!r.ok) { setErrors(r.errors); return; }
    // The lists that show it (the ideas board, My bug reports, support chats, the team's Feedback page) read again.
    for (const key of ['ideas', 'feedback-ideas', 'feedback-bugs', 'bug-reports', 'my-bug-reports', 'my-support-chats', 'support-inbox']) void queryClient.invalidateQueries({ queryKey: [key] });
    setSent(true);
  };
  /** Arrow keys move the choice, as in any radio group; only the chosen button is in the tab order. */
  const onTypeKey = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = FEEDBACK_TYPES[(FEEDBACK_TYPES.indexOf(type) + step + FEEDBACK_TYPES.length) % FEEDBACK_TYPES.length] ?? type;
    setType(next);
    (e.currentTarget.parentElement?.querySelector(`[data-type="${next}"]`) as HTMLElement | null)?.focus();
  };

  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md" />
        <Dialog.Content
          onPaste={onPaste}
          onCloseAutoFocus={(e) => e.preventDefault()}
          data-testid="feedback-card"
          className="ifc-card fixed inset-x-2 bottom-2 z-50 max-h-[94dvh] overflow-y-auto rounded-[var(--radius-card)] border border-line bg-surface p-5 text-text shadow-2xl sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[min(92vw,34rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:p-8"
        >
          {sent ? (
            <div role="status" className="flex flex-col items-center gap-3 py-10 text-center">
              <span aria-hidden className="grid size-12 place-items-center rounded-full border border-tungsten text-tungsten"><Icon name="check" className="size-6" /></span>
              <Dialog.Title className="font-display text-3xl leading-tight">{t('Card.thanksTitle')}</Dialog.Title>
              <Dialog.Description className="text-sm text-muted">{t(`Card.thanksBody.${type}`)}</Dialog.Description>
              <Dialog.Close className="mt-2 text-sm text-muted underline-offset-4 hover:text-tungsten hover:underline">{t('Card.close')}</Dialog.Close>
            </div>
          ) : (
            <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); void send(); }} aria-busy={busy}>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <Dialog.Title className="font-display text-3xl leading-tight sm:text-4xl">{t('Card.title')}</Dialog.Title>
                  <Dialog.Description className="mt-1 text-sm text-muted">{t('Card.subtitle')}</Dialog.Description>
                </div>
                <Dialog.Close aria-label={t('Card.closeLabel')} className="-me-1 -mt-1 grid size-10 shrink-0 place-items-center text-xl text-muted hover:text-tungsten">
                  <span aria-hidden>✕</span>
                </Dialog.Close>
              </div>

              <div role="radiogroup" aria-label={t('Card.typeLabel')} className="grid grid-cols-3 gap-3">
                {FEEDBACK_TYPES.map((k) => {
                  const chosen = k === type;
                  return (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      data-type={k}
                      aria-checked={chosen}
                      tabIndex={chosen ? 0 : -1}
                      onClick={() => setType(k)}
                      onKeyDown={onTypeKey}
                      className={clsx(platformButtonClass, 'relative flex-col gap-1.5 px-2 py-3.5 sm:flex-row', chosen && clsx(platformButtonSelectedClass, 'font-semibold'))}
                    >
                      <Icon name={ICONS[k]} className="size-4 shrink-0" />
                      <span>{t(`Card.types.${k}`)}</span>
                      {chosen && <span aria-hidden className="absolute end-1.5 top-1.5"><Icon name="check" className="size-3" /></span>}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col">
                <label htmlFor={textId} className={fieldLabelClass}>{t('Card.messageLabel')}</label>
                <textarea
                  id={textId}
                  className={clsx(inputClass, 'min-h-36 resize-y')}
                  rows={6}
                  value={message}
                  placeholder={t(`Card.placeholder.${type}`)}
                  aria-describedby={countId}
                  aria-invalid={count > MAX_FEEDBACK_CHARS}
                  onChange={(e) => setMessage(e.target.value)}
                />
                <p id={countId} className={clsx('mt-1 self-end text-xs tabular-nums', count > MAX_FEEDBACK_CHARS ? 'text-danger' : 'text-muted')}>
                  {t('Card.count', { count: fmtNumber(count), max: fmtNumber(MAX_FEEDBACK_CHARS) })}
                </p>
              </div>

              <div
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); take(e.dataTransfer.files?.[0]); }}
                className={clsx('flex flex-col items-center gap-3 border border-dashed px-4 py-5 text-center', dragging ? 'border-tungsten bg-tungsten-soft' : 'border-line')}
              >
                {file && preview ? (
                  <div className="flex w-full items-center gap-3 text-start">
                    <img src={preview} alt={t('Card.thumbAlt')} className="size-16 shrink-0 border border-line object-cover" />
                    <span className="min-w-0 flex-1 truncate text-sm">{file.name}</span>
                    <button type="button" onClick={() => setFile(null)} className="shrink-0 text-sm text-muted underline-offset-4 hover:text-tungsten hover:underline" aria-label={t('Card.removeLabel', { name: file.name })}>
                      {t('Card.remove')}
                    </button>
                  </div>
                ) : (
                  <>
                    <button type="button" onClick={() => pickRef.current?.click()} aria-describedby={hintId} className={clsx(platformButtonClass, 'px-5')}>
                      <Icon name="image" className="size-4" />{t('Card.attach')}
                    </button>
                    <p id={hintId} className="text-xs text-muted">{t('Card.attachHint')}</p>
                  </>
                )}
                <input ref={pickRef} type="file" accept={SHOT_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
              </div>

              <p className="text-xs text-muted">{t('Card.privacy')}</p>

              <div aria-live="assertive" role="alert" className={clsx('text-sm text-danger', !errors.length && 'sr-only')}>
                {errors.join(' ')}
              </div>

              <div className="flex items-center justify-end gap-4">
                <Dialog.Close className="text-sm text-muted hover:text-tungsten">{t('Card.cancel')}</Dialog.Close>
                <Button type="submit" disabled={!canSend}>{busy ? t('Card.sending') : t('Card.send')}</Button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A button that opens the card on a type: Help, Report a Bug and the ideas board use it while the switch is on. */
export function OpenFeedbackCardButton({ type, children, className, variant = 'secondary' }: { type: FeedbackType; children: React.ReactNode; className?: string; variant?: 'primary' | 'secondary' }) {
  const show = useFeedbackCard((s) => s.show);
  return <Button type="button" variant={variant} className={className} onClick={() => show(type)}>{children}</Button>;
}

/** Report a Bug while the card is on: the card opens on Bug as the page loads; closing it goes back. */
export function useOpenCardOnArrival(type: FeedbackType, active: boolean) {
  const navigate = useNavigate();
  const show = useFeedbackCard((s) => s.show);
  useEffect(() => {
    if (!active) return;
    show(type, () => { if (window.history.state?.idx > 0) navigate(-1); });
  }, [active, type, show, navigate]);
}
