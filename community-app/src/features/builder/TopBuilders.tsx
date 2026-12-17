import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getTopBuilders, scorecardOn } from '@/core/builder';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';

/** Top Builders (switch beta_builder_scorecard): the ten members with the most points. Members can leave it in Settings. */
export function TopBuilders() {
  const { t } = useT('builder');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const on = scorecardOn();
  const { data } = useQuery({ queryKey: ['builder-top', account.id, version], queryFn: () => getTopBuilders(viewer), enabled: on && Boolean(viewer.member) });
  if (!on || !viewer.member) return null;
  return (
    <section aria-labelledby="top-builders" className="flex flex-col gap-3 border border-line p-4">
      <h2 id="top-builders" className="font-display text-2xl">{t('Top.title')}</h2>
      <p className="text-sm text-muted">{t('Top.intro')} <Link to="/settings#builder" className="text-tungsten underline-offset-4 hover:underline">{t('Top.yours')}</Link></p>
      {!data?.length ? <p className="text-sm text-muted">{t('Top.none')}</p> : (
        <ol className="flex flex-col gap-1 text-sm">
          {data.map((b, i) => (
            <li key={b.profileId} className="flex items-center justify-between gap-3 border-t border-line pt-1 first:border-t-0">
              <span className="min-w-0 truncate">{i + 1}. {b.handle ? <Link to={`/members/${b.handle}`} className="hover:underline">{b.name}</Link> : b.name}</span>
              <span className="shrink-0 text-muted tabular-nums">{t('Top.line', { count: b.points, level: b.level ? t(`levels.${b.level}`) : '' })}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
