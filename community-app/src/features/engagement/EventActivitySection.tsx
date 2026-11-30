/**
 * Settings, Your event activity (Engagement Tracker; Joey, Nov 30: members see their own data and can turn off location
 * sharing). Their check-ins, card shares and who they met, a switch for keeping where they are when they check in, a
 * switch that shows their Engagement Card's numbers to other members (off to start), and a button that forgets every
 * place already kept (the check-ins stay). Behind the switch engagement_tracker.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { forgetMyLocations, getMyActivity, setShareLocation, setShowCard } from '@/core/engagement';
import { useT } from '@/core/i18n';
import { Button, ErrorList, Skeleton, Switch } from '@/design-system';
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
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toggle = useMutation({
    mutationFn: (on: boolean) => setShareLocation(viewer, on),
    onSuccess: (r) => { if (r.ok) { setError(null); void qc.invalidateQueries({ queryKey: key }); } else setError(r.errors[0] ?? null); },
  });
  const showCard = useMutation({
    mutationFn: (on: boolean) => setShowCard(viewer, on),
    onSuccess: (r) => {
      if (r.ok) { setError(null); void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: ['engagement-card'] }); } else setError(r.errors[0] ?? null);
    },
  });
  const forget = useMutation({
    mutationFn: () => forgetMyLocations(viewer),
    onSuccess: (r) => { if (r.ok) { setNote(t('Mine.forgotten', { count: r.value })); setError(null); void qc.invalidateQueries({ queryKey: key }); } else setError(r.errors[0] ?? null); },
  });
  const a = q.data?.ok ? q.data.value : null;
  const kept = a ? a.checkIns.filter((c) => c.lat !== null).length : 0;

  return (
    <Section anchor="event-activity" title={t('Mine.title')} description={t('Mine.description')}>
      {q.isLoading ? <Skeleton className="h-40" /> : !a ? <ErrorList errors={[q.data && !q.data.ok ? q.data.errors[0] ?? '' : t('Mine.failed')]} /> : (
        <>
          <Row label={t('Mine.shareLocation')} hint={t('Mine.shareLocationHint')}>
            <Switch checked={a.shareLocation} onChange={(v) => toggle.mutate(v)} disabled={toggle.isPending} label={t('Mine.shareLocation')} />
          </Row>
          <Row label={t('Mine.showCard')} hint={t('Mine.showCardHint')}>
            <Switch checked={a.showCard} onChange={(v) => showCard.mutate(v)} disabled={showCard.isPending} label={t('Mine.showCard')} />
          </Row>
          {kept > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="secondary" onClick={() => forget.mutate()} disabled={forget.isPending}>{t('Mine.forget', { count: kept })}</Button>
              <span className="text-xs text-muted">{t('Mine.forgetHint')}</span>
            </div>
          )}
          {note && <p role="status" className="text-sm text-tungsten">{note}</p>}
          {error && <ErrorList errors={[error]} />}
          <ActivityView activity={a} />
        </>
      )}
    </Section>
  );
}
