/**
 * The Collective Kindness Code on one card (KC-001, owner mockup Dec 19, 2026): the shortened Code a member reads before
 * agreeing. The full Code stays in src/legal/code-of-conduct.md (/code-of-conduct); only this card is shortened. Dark card
 * with a gold top border whatever the reader's theme (data-theme="dark"), gold eyebrow, a two-line serif title, the values,
 * then "We do" (green ticks) and "We don’t" (coral crosses) side by side, stacking on phones. The words are in the conduct
 * namespace (Card), in every language; the title is the Code's name and stays in English, like names.conduct.
 *
 * KindnessAgreement adds the agree box and button under the card. It is used by the login pop-up (KindnessGate) and by the
 * /welcome/code-of-conduct page (AgreePage). Keyboard and screen-reader friendly: the box is a real checkbox with its label,
 * a missing tick is said in an alert next to it and focus goes back to the box.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { agreeToConduct, CONDUCT, CONDUCT_PATH } from '@/core/conduct';
import { Button, ErrorList } from '@/design-system';
import { useT } from '@/core/i18n';

const DO_KEYS = ['kindness', 'respect', 'feedback', 'credit', 'writing', 'safety'] as const;
const DONT_KEYS = ['harass', 'pressure', 'share', 'scams', 'promise'] as const;
const VALUE_KEYS = ['kindness', 'collaboration', 'fairness', 'honesty'] as const;

type Heading = 'h1' | 'h2';

export function KindnessCard({ titleId, as: H = 'h2', children, onFullCode }: {
  titleId: string;
  as?: Heading;
  children?: React.ReactNode;
  /** Called when "Read the full Code" is followed (the pop-up uses it to let the page through). */
  onFullCode?: () => void;
}) {
  const { t } = useT('conduct');
  return (
    <section
      data-theme="dark"
      aria-labelledby={titleId}
      className="kc-card relative w-full overflow-hidden rounded-xl border border-white/10 border-t-[3px] border-t-[var(--color-gold)] bg-[#17161b] text-text shadow-2xl"
    >
      <div className="px-5 pb-5 pt-7 sm:px-10 sm:pb-6 sm:pt-8">
        <p className="text-[0.78rem] font-semibold uppercase tracking-[0.16em] text-[var(--color-gold)]">{t('Card.eyebrow')}</p>
        <H id={titleId} lang="en" tabIndex={-1} className="title-serif mt-3 outline-none font-display text-[2.6rem] font-semibold leading-[0.98] tracking-[-0.01em] sm:text-[3.5rem]">
          <span className="block text-[#f4efe6]">{t('names.cardTitleTop')}</span>{' '}
          <span className="block text-[var(--color-gold)]">{t('names.cardTitleBottom')}</span>
        </H>
        <p className="mt-4 text-base font-semibold text-text">{t('Card.subtitle')}</p>
        <p className="mt-2 text-base italic leading-snug text-muted sm:text-lg">{t('Card.where')}</p>
        <ul aria-label={t('Card.valuesLabel')} className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          {VALUE_KEYS.map((k, i) => (
            <li key={k} className="flex items-center gap-3">
              {t(`Card.values.${k}`)}
              {i < VALUE_KEYS.length - 1 && <span aria-hidden className="text-[var(--color-gold)]">·</span>}
            </li>
          ))}
        </ul>

        <div className="mt-5 grid gap-6 sm:grid-cols-2 sm:gap-12">
          <div className="border-t border-white/10 pt-5">
            <h3 id={`${titleId}-do`} className="text-[0.78rem] font-semibold uppercase tracking-[0.14em] text-[var(--color-success)]">{t('Card.doTitle')}</h3>
            <ul aria-labelledby={`${titleId}-do`} className="mt-4 flex flex-col gap-3">
              {DO_KEYS.map((k) => (
                <li key={k} className="flex gap-3 text-[0.98rem] leading-snug text-text">
                  <span aria-hidden className="mt-px w-4 shrink-0 font-bold text-[var(--color-success)]">✓</span>
                  <span>{t(`Card.do.${k}`)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="border-t border-white/10 pt-5">
            <h3 id={`${titleId}-dont`} className="text-[0.78rem] font-semibold uppercase tracking-[0.14em] text-[var(--color-danger)]">{t('Card.dontTitle')}</h3>
            <ul aria-labelledby={`${titleId}-dont`} className="mt-4 flex flex-col gap-3">
              {DONT_KEYS.map((k) => (
                <li key={k} className="flex gap-3 text-[0.98rem] leading-snug text-text">
                  <span aria-hidden className="mt-px w-4 shrink-0 font-bold text-[var(--color-danger)]">×</span>
                  <span>{t(`Card.dont.${k}`)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <p className="mt-7 rounded-lg border border-white/10 border-l-[3px] border-l-[var(--color-gold)] bg-white/[0.03] px-5 py-4 text-[0.98rem] leading-relaxed text-text">
          <strong className="font-semibold text-[var(--color-gold)]">{t('Card.calloutLead')}</strong> {t('Card.calloutBody')}
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="text-muted">{t('Card.version', { version: CONDUCT.version })}</span>
          <Link to={CONDUCT_PATH} onClick={onFullCode} className="font-semibold text-[var(--color-gold)] underline-offset-4 hover:underline focus-visible:underline">
            {t('Card.fullCode')} <span aria-hidden>→</span>
          </Link>
        </div>
      </div>
      {children && <div className="border-t border-white/10 px-5 py-5 sm:px-10">{children}</div>}
    </section>
  );
}

/** The agree box and button under the card. onAgreed runs once the agreement is saved. */
export function KindnessAgreement({ onAgreed, boxRef }: { onAgreed: () => void; boxRef?: React.RefObject<HTMLInputElement | null> }) {
  const { t } = useT('conduct');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [ticked, setTicked] = useState(false);
  const [missing, setMissing] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const ownBox = useRef<HTMLInputElement>(null);
  const box = boxRef ?? ownBox;

  async function agree(e: React.FormEvent) {
    e.preventDefault();
    if (!ticked) { setMissing(true); box.current?.focus(); return; }
    setBusy(true);
    const r = await agreeToConduct(viewer, CONDUCT.version);
    setBusy(false);
    if (!r.ok) { setErrors(r.errors); return; }
    await qc.invalidateQueries({ queryKey: ['conduct-status'] });
    onAgreed();
  }

  return (
    <form onSubmit={agree} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
        <div className="flex items-start gap-3">
          <input
            ref={box}
            id="conduct-agree"
            type="checkbox"
            checked={ticked}
            onChange={(e) => { setTicked(e.target.checked); if (e.target.checked) setMissing(false); }}
            aria-invalid={missing || undefined}
            aria-describedby={missing ? 'conduct-agree-error' : undefined}
            className="mt-0.5 size-5 shrink-0 accent-[var(--color-gold)]"
          />
          <label htmlFor="conduct-agree" className="text-sm leading-snug text-text">{t('Agree.checkbox')}</label>
        </div>
        <div className="shrink-0"><Button type="submit" disabled={busy} className="w-full sm:w-auto">{busy ? t('Agree.saving') : t('Agree.agree')}</Button></div>
      </div>
      {missing && <p id="conduct-agree-error" role="alert" className="ps-8 text-sm text-danger">{t('Agree.tickFirst')}</p>}
      {errors.length > 0 && <ErrorList errors={errors} />}
    </form>
  );
}
