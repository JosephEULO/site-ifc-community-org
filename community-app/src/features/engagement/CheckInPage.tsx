/**
 * /check-in/:token, where an event's QR code opens when a member scans it with their phone camera (Engagement Tracker; Joey,
 * Nov 30). Signed out: it keeps the code for 30 minutes and asks them to sign in, then brings them back here. Signed in: it
 * shows the event and checks them in with one press, adding roughly where they are only if they leave that on and their
 * phone allows it (the browser asks). The member card app sends the same check-in itself (docs/engagement-tracker-check-in-format.md).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { clearPendingCheckIn, rememberPendingCheckIn } from './pendingCheckIn';
import { isModuleOn, modulesReady } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { checkIn, previewCheckIn, type CheckInDone } from '@/core/engagement';
import { useT } from '@/core/i18n';
import { fmtDateTime } from '@/core/i18n/format';
import { Button, ButtonLink, Card, EmptyState, ErrorList, Skeleton, Switch } from '@/design-system';

/** Where the phone is, rounded later by the data service; null if the member says no, the phone can't tell or it takes too long. */
function wherePhoneIs(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) { resolve(null); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 120_000 },
    );
  });
}

export function CheckInPage() {
  const { t } = useT('engagement');
  const { token = '' } = useParams();
  const { viewer, account } = useViewer();
  const qc = useQueryClient();
  const signedIn = Boolean(viewer.member);
  const on = modulesReady() && isModuleOn('engagement_tracker');
  const preview = useQuery({ queryKey: ['check-in-preview', token, account.id], queryFn: () => previewCheckIn(viewer, token), enabled: signedIn && on, retry: false });
  const [shareLocation, setShareLocation] = useState<boolean | null>(null);
  // The member's saved choice (Settings) decides; off there means the phone is never asked (Code check M1).
  const savedShare = preview.data?.ok ? preview.data.value.shareLocation : false;
  const share = savedShare && (shareLocation ?? true);
  const [done, setDone] = useState<CheckInDone | null>(null);
  const [error, setError] = useState<string | null>(null);
  const go = useMutation({
    mutationFn: async () => checkIn(viewer, token, share ? await wherePhoneIs() : null),
    onSuccess: (r) => {
      if (r.ok) { setDone(r.value); setError(null); void qc.invalidateQueries({ queryKey: ['my-engagement'] }); } else setError(r.errors[0] ?? null);
    },
  });

  useEffect(() => { if (!signedIn && /^[A-Za-z0-9_-]{32}$/.test(token)) rememberPendingCheckIn(token); }, [signedIn, token]);
  useEffect(() => { if (signedIn) clearPendingCheckIn(); }, [signedIn]);

  if (!modulesReady()) return <Skeleton className="h-64" />;
  if (!on) return <EmptyState page title={t('Page.offTitle')} action={<ButtonLink to="/" variant="secondary">{t('Page.home')}</ButtonLink>}>{t('Page.offBody')}</EmptyState>;
  if (!signedIn) {
    return (
      <EmptyState page title={t('Page.signInTitle')}
        action={<div className="flex flex-wrap justify-center gap-2"><ButtonLink to="/sign-in">{t('Page.signIn')}</ButtonLink><ButtonLink to="/join" variant="secondary">{t('Page.join')}</ButtonLink></div>}>
        {t('Page.signInBody')}
      </EmptyState>
    );
  }
  if (preview.isLoading) return <Skeleton className="h-64" />;
  if (!preview.data?.ok) {
    return <EmptyState page title={t('Page.badTitle')} action={<ButtonLink to="/events" variant="secondary">{t('Page.events')}</ButtonLink>}>{preview.data?.errors[0] ?? t('Page.badBody')}</EmptyState>;
  }
  const p = preview.data.value;
  const when = (done?.checkedInAt ?? p.checkedInAt);

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4">
      <p className="label-caps text-muted">{t('Page.eyebrow')}</p>
      <Card className="flex flex-col gap-4 p-6">
        <div>
          <h1 className="font-display text-3xl">{p.event.title}</h1>
          <p className="mt-1 text-sm text-muted">{fmtDateTime(p.event.startsAt)} · {p.event.location}</p>
        </div>
        {when ? (
          <div role="status" className="flex flex-col gap-2">
            <p className="text-lg font-medium text-success">{t('Page.checkedIn', { when: fmtDateTime(when, { hour: 'numeric', minute: '2-digit' }) })}</p>
            {done && <p className="text-sm text-muted">{done.locationSaved ? t('Page.placeSaved') : t('Page.placeNotSaved')}</p>}
            <div className="flex flex-wrap gap-2 pt-2">
              <ButtonLink to={`/events/${p.event.id}`}>{t('Page.toEvent')}</ButtonLink>
              <ButtonLink to="/settings#event-activity" variant="secondary">{t('Page.myActivity')}</ButtonLink>
            </div>
          </div>
        ) : !p.open ? (
          <p className="text-muted">{p.message}</p>
        ) : (
          <>
            {p.shareLocation ? (
              <label className="flex items-start justify-between gap-4 rounded border border-line p-3">
                <span className="flex flex-col">
                  <span className="text-sm font-medium">{t('Page.addPlace')}</span>
                  <span className="text-xs text-muted">{t('Page.addPlaceHint')}</span>
                </span>
                <Switch checked={share} onChange={setShareLocation} label={t('Page.addPlace')} />
              </label>
            ) : (
              <p className="text-sm text-muted">{t('Page.locationOff')} <Link to="/settings#event-activity" className="text-tungsten hover:underline">{t('Page.locationOffLink')}</Link></p>
            )}
            <Button onClick={() => go.mutate()} disabled={go.isPending} className="w-full">{go.isPending ? t('Page.checkingIn') : t('Page.checkIn')}</Button>
          </>
        )}
        {error && <ErrorList errors={[error]} />}
      </Card>
      <p className="text-center text-xs text-muted"><Link to="/settings#event-activity" className="hover:text-tungsten">{t('Page.privacy')}</Link></p>
    </div>
  );
}
