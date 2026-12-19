/**
 * The welcome step every member takes once (and again when the Code changes): read the Collective Kindness Code, tick
 * "I've read The Collective Kindness Code and agree to follow it", press Agree. Then on to the page they were going to (or the
 * home page). Keyboard and screen-reader friendly: the box is a real checkbox with its label, a missing tick is said
 * in an alert next to it and focus goes back to the box.
 */
import { useQueryClient, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { modulesReady } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { agreeToConduct, CONDUCT, CONDUCT_PATH, conductOn, getConductStatus } from '@/core/conduct';
import { Button, ErrorList, Skeleton } from '@/design-system';
import { useT } from '@/core/i18n';
import { conductStatusKey, safeNext } from '../welcome/WelcomeGate';
import { ConductBody, useConductText } from './ConductText';

export function AgreePage() {
  const { t } = useT('conduct');
  const { viewer } = useViewer();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const next = safeNext(params.get('next'));
  const memberId = viewer.member?.id ?? null;
  const { title } = useConductText();
  const [ticked, setTicked] = useState(false);
  const [missing, setMissing] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const { data } = useQuery({ queryKey: conductStatusKey(memberId), queryFn: () => getConductStatus(viewer), enabled: Boolean(memberId) && modulesReady() && conductOn() });

  if (!modulesReady()) return <Skeleton className="h-80" />;
  if (!memberId) return <Navigate to="/sign-in" replace />;
  if (!conductOn()) return <Navigate to={CONDUCT_PATH} replace />;
  if (data?.agreed) return <Navigate to={next} replace />;

  async function agree(e: React.FormEvent) {
    e.preventDefault();
    if (!ticked) { setMissing(true); box.current?.focus(); return; }
    setBusy(true);
    const r = await agreeToConduct(viewer, CONDUCT.version);
    setBusy(false);
    if (!r.ok) { setErrors(r.errors); return; }
    await qc.invalidateQueries({ queryKey: ['conduct-status'] });
    navigate(next, { replace: true });
  }

  return (
    <article aria-labelledby="conduct-agree-title" className="mx-auto flex max-w-[72ch] flex-col gap-6 pb-8">
      <header className="flex flex-col gap-2">
        <p className="label-caps text-tungsten">{t('Agree.eyebrow')}</p>
        <h1 id="conduct-agree-title" className="font-display text-4xl leading-tight sm:text-5xl">{t('Agree.title')}</h1>
        <p className="text-muted">{t('Agree.intro')}</p>
      </header>
      <section aria-labelledby="conduct-text-title" className="border border-line bg-surface px-5 py-5 text-base leading-relaxed text-text/90 sm:px-7">
        <h2 id="conduct-text-title" lang="en" className="font-display text-2xl">{title ?? t('names.conduct')}</h2>
        <div className="mt-2"><ConductBody /></div>
      </section>
      <form onSubmit={agree} noValidate className="flex flex-col gap-4 border-t border-line pt-6">
        <div className="flex items-start gap-3">
          <input
            ref={box}
            id="conduct-agree"
            type="checkbox"
            checked={ticked}
            onChange={(e) => { setTicked(e.target.checked); if (e.target.checked) setMissing(false); }}
            aria-invalid={missing || undefined}
            aria-describedby={missing ? 'conduct-agree-error' : undefined}
            className="mt-0.5 size-5 shrink-0 accent-[var(--color-tungsten)]"
          />
          <label htmlFor="conduct-agree" className="text-sm leading-snug">{t('Agree.checkbox')}</label>
        </div>
        {missing && <p id="conduct-agree-error" role="alert" className="ps-8 text-sm text-danger">{t('Agree.tickFirst')}</p>}
        {errors.length > 0 && <ErrorList errors={errors} />}
        <div><Button type="submit" disabled={busy} className="w-full sm:w-auto">{busy ? t('Agree.saving') : t('Agree.agree')}</Button></div>
        <p className="text-xs text-muted">{t('Agree.versionNote', { version: CONDUCT.version })}</p>
      </form>
    </article>
  );
}
