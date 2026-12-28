/**
 * Discover's two crew rows (Joey, Dec 2, 2026): "Crews near you", matched to the city on the member's profile (never
 * device or browser location: "Remove location tracking All together"), and "Crews looking for you", crews with an open
 * role that fits the member's own roles. Each row hides when it has nothing; both show only while Independent Crews is on
 * (or to the Super Admin, to try it).
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { crewsLookingFor, listCrews, type CrewMatch } from '@/core/crews';
import { useT } from '@/core/i18n';
import { Button, Card } from '@/design-system';
import { AskToJoinDialog, CrewCardView, canSeeCrews, useCrewsKey } from './CrewParts';

export function CrewDiscoverRows() {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const key = useCrewsKey();
  const shown = canSeeCrews(viewer);
  const { data: near = [] } = useQuery({ queryKey: ['crews', 'near', ...key], queryFn: () => listCrews(viewer, 'near'), enabled: shown });
  const { data: forMe = [] } = useQuery({ queryKey: ['crews', 'for-me', ...key], queryFn: () => crewsLookingFor(viewer), enabled: shown });
  const [asking, setAsking] = useState<CrewMatch | null>(null);
  if (!shown || (!near.length && !forMe.length)) return null;
  return (
    <>
      {near.length > 0 && (
        <section aria-labelledby="discover-crews-near">
          <Card className="p-5">
            <h2 id="discover-crews-near" className="mb-1 font-display text-2xl">{t('discover.near')}</h2>
            <p className="mb-4 text-sm text-muted">{t('discover.nearBody')}</p>
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label={t('discover.near')}>
              {near.slice(0, 6).map((c) => <li key={c.id}><CrewCardView crew={c} headingLevel="h3" /></li>)}
            </ul>
          </Card>
        </section>
      )}
      {forMe.length > 0 && (
        <section aria-labelledby="discover-crews-for-me">
          <Card className="p-5">
            <h2 id="discover-crews-for-me" className="mb-1 font-display text-2xl">{t('discover.forMe')}</h2>
            <p className="mb-4 text-sm text-muted">{t('discover.forMeBody')}</p>
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label={t('discover.forMe')}>
              {forMe.slice(0, 6).map((c) => (
                <li key={c.id}>
                  <CrewCardView crew={c} headingLevel="h3">
                    <div className="flex flex-col gap-2 border-t border-line pt-3">
                      <p className="text-sm break-words">{t('discover.matched', { roles: c.matchedRoles.map((r) => t(`roles.${r}`)).join(', ') })}</p>
                      {c.remote && <p className="text-xs text-tungsten">{t('discover.remoteNote')}</p>}
                      <div><Button type="button" className="px-3 py-2" aria-label={t('discover.askLabel', { name: c.name })} onClick={() => setAsking(c)}>{t('askToJoin')}</Button></div>
                    </div>
                  </CrewCardView>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}
      {asking && <AskToJoinDialog crew={asking} role={asking.matchedRoles[0]} onClose={() => setAsking(null)} />}
    </>
  );
}
