/**
 * The public pilot program page (beta_page): what the pilot is, its phases and dates (read live, they can slip), what
 * testing earns and the steps to free months of Collective+. Guests get Request an invite, which goes to the same /join
 * every guest link uses: joining stays invite-only, so this page never opens sign-up. Members get Pilot HQ when it is on.
 * Every tap target is at least 44px tall.
 */
import { useCallback, useEffect, useState } from 'react';
import { Button, ButtonLink, Card, Icon, PageHeader, Skeleton, fmtDate, isSignedIn, isSwitchOn, moduleNamespace, useT, useViewer } from '@/core/public';
import { getInfo, type PilotInfo } from '../client/api';

const NS = moduleNamespace('beta_page');
const tap = 'min-h-11';
const day = (d: string) => fmtDate(`${d}T12:00:00Z`, { month: 'long', day: 'numeric', year: 'numeric' });

export default function Screen({ load = getInfo }: { load?: () => Promise<PilotInfo | null> }) {
  const { t } = useT(NS);
  const { viewer } = useViewer();
  const member = isSignedIn(viewer);
  const [info, setInfo] = useState<PilotInfo | null | undefined>(undefined);
  const fetchInfo = useCallback(async () => setInfo(await load()), [load]);
  useEffect(() => { void fetchInfo(); }, [fetchInfo]);

  const actions = member
    ? (isSwitchOn('beta_hq') ? <ButtonLink to="/beta-hq" className={tap}>{t('cta.hq')}</ButtonLink> : <ButtonLink to="/report-bug" variant="secondary" className={tap}>{t('cta.report')}</ButtonLink>)
    : (
      <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-3">
        <ButtonLink to="/join" className={tap}>{t('cta.request')}</ButtonLink>
        <ButtonLink to="/sign-in" variant="ghost" className={tap}>{t('cta.signIn')}</ButtonLink>
      </div>
    );

  return (
    <article className="space-y-8">
      <PageHeader eyebrow={t('hero.eyebrow')} title={t('hero.title')}>{t('hero.intro')}</PageHeader>
      {/* The invitation line sits under the buttons, never beside them (QA on the live page, Dec 30). */}
      <div className="space-y-3">
        {actions}
        {!member && <p className="text-sm text-muted">{t('cta.inviteOnly')}</p>}
      </div>

      <section aria-labelledby="pilot-how">
        <h2 id="pilot-how" className="font-display text-2xl">{t('how.heading')}</h2>
        <ol className="mt-3 grid gap-3 sm:grid-cols-3">
          {(['one', 'two', 'three'] as const).map((k, i) => (
            <li key={k}><Card className="h-full p-4 text-sm"><span className="font-display text-3xl text-tungsten">{i + 1}</span><p className="mt-2">{t(`how.${k}`)}</p></Card></li>
          ))}
        </ol>
      </section>

      {info === undefined && <Skeleton className="h-64" />}
      {info === null && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">{t('loadFailed')}<Button variant="secondary" className={tap} onClick={() => { setInfo(undefined); void fetchInfo(); }}>{t('retry')}</Button></div>
      )}
      {info && (
        <>
          <section aria-labelledby="pilot-phases">
            <h2 id="pilot-phases" className="font-display text-2xl">{t('phases.heading')}</h2>
            <ol className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {info.phases.map((p, i) => (
                <li key={p.id}>
                  <Card className={`h-full p-4 ${info.current_phase === p.id ? 'border-tungsten' : ''}`}>
                    <p className="label-caps text-xs text-muted">{i + 1}{info.current_phase === p.id && <span className="ml-2 text-tungsten">{t('phases.now')}</span>}</p>
                    <h3 className="mt-1 font-display text-xl">{t(`phases.${p.id}`)}</h3>
                    <p className="text-sm">{t('phases.dates', { from: day(p.starts_on), to: day(p.ends_on) })}</p>
                    <p className="mt-1 text-sm text-muted">{t(`phases.${p.id}Body`)}</p>
                  </Card>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-muted">{t('phases.note')}</p>
          </section>

          <section aria-labelledby="pilot-earn">
            <h2 id="pilot-earn" className="font-display text-2xl">{t('earn.heading')}</h2>
            <p className="mt-1 text-sm text-muted">{t('earn.intro')}</p>
            <ul className="mt-3 space-y-2 text-sm">
              {[
                t('earn.bugs', { minor: info.points.bug_minor, major: info.points.bug_major, critical: info.points.bug_critical }),
                t('earn.helpful', { n: info.points.helpful }),
                t('earn.duplicate', { n: info.points.bug_duplicate }),
                t('earn.fix', { n: info.points.fix_checked }),
                t('earn.ideas', { a: info.points.idea_accepted, b: info.points.idea_shipped }),
                t('earn.toTest', { n: info.points.to_test_done, m: info.points.to_test_untested, cap: info.to_test_daily_cap }),
                t('earn.phase', { n: info.points.phase_complete }),
              ].map((line) => <li key={line} className="flex gap-2"><Icon name="check" className="mt-0.5 size-4 shrink-0 text-tungsten" />{line}</li>)}
            </ul>
            <p className="mt-3 text-sm text-muted">{t('earn.boosts')}</p>
          </section>

          <section aria-labelledby="pilot-steps">
            <h2 id="pilot-steps" className="font-display text-2xl">{t('steps.heading')}</h2>
            <p className="mt-1 text-sm text-muted">{t('steps.intro')}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {(['founding', 'pilot'] as const).map((stage) => (
                <Card key={stage} className="p-4 text-sm">
                  <h3 className="font-display text-xl">{t(`steps.${stage}`, { base: info.steps.base[stage], cap: info.steps.caps[stage] })}</h3>
                  <p className="mt-1 text-muted">{t('steps.list', { points: info.steps.points.slice(0, info.steps.base[stage]).join(', ') })}</p>
                </Card>
              ))}
            </div>
            <p className="mt-2 text-sm text-muted">{t('steps.bonus', { every: info.steps.bonus_every, max: info.steps.max_bonus })}</p>
          </section>
        </>
      )}

      <p className="border-t border-line pt-4 text-sm">{t('free')}</p>
      <div>{actions}</div>
    </article>
  );
}
