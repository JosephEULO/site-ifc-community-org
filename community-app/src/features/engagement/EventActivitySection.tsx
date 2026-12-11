/**
 * Settings, Your event activity (Engagement Tracker; Joey, Nov 30: members see their own data). Their check-ins, card
 * shares and who they met (with a gold star by members and a green check by people who joined after getting their card),
 * and a switch that shows their Engagement Card's numbers to other members (off to start). No location is ever kept
 * (Joey, Dec 2). Behind the switch engagement_tracker.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { getMyActivity, setShowCard } from '@/core/engagement';
import { useT } from '@/core/i18n';
import { ErrorList, Skeleton, Switch } from '@/design-system';
import { Row, Section } from '@/features/settings/SettingsParts';
import { ActivityView } from './ActivityView';

export function EventActivitySection() {
  if (!isModuleOn('engagement_tracker')) return null;
  return <Inner />;
}

function Inner() {
  const { t } = useT('engagement');
  const { viewer, account } = useViewer();
  const qc = useQueryClient();
  const key = ['my-engagement', account.id];
  const q = useQuery({ queryKey: key, queryFn: () => getMyActivity(viewer) });
  const [error, setError] = useState<string | null>(null);
  const showCard = useMutation({
    mutationFn: (on: boolean) => setShowCard(viewer, on),
    onSuccess: (r) => {
      if (r.ok) { setError(null); void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: ['engagement-card'] }); } else setError(r.errors[0] ?? null);
    },
  });
  const a = q.data?.ok ? q.data.value : null;

  return (
    <Section anchor="event-activity" title={t('Mine.title')} description={t('Mine.description')}>
      {q.isLoading ? <Skeleton className="h-40" /> : !a ? <ErrorList errors={[q.data && !q.data.ok ? q.data.errors[0] ?? '' : t('Mine.failed')]} /> : (
        <>
          <Row label={t('Mine.showCard')} hint={t('Mine.showCardHint')}>
            <Switch checked={a.showCard} onChange={(v) => showCard.mutate(v)} disabled={showCard.isPending} label={t('Mine.showCard')} />
          </Row>
          {error && <ErrorList errors={[error]} />}
          <ActivityView activity={a} />
        </>
      )}
    </Section>
  );
}
