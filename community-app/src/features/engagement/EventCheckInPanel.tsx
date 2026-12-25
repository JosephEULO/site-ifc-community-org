/**
 * Check-in code on an in-person event's page (Engagement Tracker; Joey, Nov 30: "Allow the app to scan an Event Qr Code
 * that will feed into the Engagement Tracker Module"). Only the event's hosts (its creator, its Room's moderators and the
 * community team) see it: the QR code to show or print, a link to copy, a button to swap the code for a new one (the old one
 * stops working at once), and who has checked in so far. Behind the switch engagement_tracker.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { isModuleOn } from '@/core/api';
import { spaceStore } from '@/core/api/adminStore';
import { useViewer } from '@/core/auth/useViewer';
import { getCheckInCode, getEventCheckIns, makeCheckInCode, type CheckInCode } from '@/core/engagement';
import { useT } from '@/core/i18n';
import { fmtDateTime } from '@/core/i18n/format';
import { canManageEvent } from '@/core/permissions';
import type { CommunityEvent } from '@/core/types';
import { Avatar, Button, Card, ErrorList } from '@/design-system';
import { QrCode } from '@/features/networking/qr';

export function EventCheckInPanel({ event }: { event: CommunityEvent }) {
  const { viewer } = useViewer();
  const space = event.spaceId ? spaceStore.byId(event.spaceId) : undefined;
  if (!isModuleOn('engagement_tracker') || event.online || !canManageEvent(viewer, event, space)) return null;
  return <CheckInPanel event={event} />;
}

function CheckInPanel({ event }: { event: CommunityEvent }) {
  const { t } = useT('engagement');
  const { viewer, account } = useViewer();
  const qc = useQueryClient();
  const key = ['check-in-code', event.id, account.id];
  const code = useQuery({ queryKey: key, queryFn: () => getCheckInCode(viewer, event.id) });
  const list = useQuery({ queryKey: ['event-check-ins', event.id, account.id], queryFn: () => getEventCheckIns(viewer, event.id), enabled: Boolean(code.data?.ok && code.data.value.token) });
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const make = useMutation({
    mutationFn: (rotate: boolean) => makeCheckInCode(viewer, event.id, rotate),
    onSuccess: (r) => {
      if (r.ok) { qc.setQueryData(key, r); setError(null); setConfirmRotate(false); } else setError(r.errors[0] ?? null);
    },
  });

  if (code.isLoading) return null;
  // A refusal (not a host after all, or the switch went off): nothing to show.
  if (!code.data?.ok) return null;
  const c = code.data.value;
  const people = list.data?.ok ? list.data.value : null;

  return (
    <Card className="flex flex-col gap-4 p-5" aria-labelledby="check-in-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="check-in-heading" className="font-display text-xl">{t('Panel.title')}</h2>
        <p className="text-sm text-muted">{t('Panel.window', { opens: fmtDateTime(c.event.opensAt), closes: fmtDateTime(c.event.closesAt) })}</p>
      </div>
      {!c.token ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-muted">{t('Panel.none')}</p>
          <Button onClick={() => make.mutate(false)} disabled={make.isPending}>{t('Panel.make')}</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <div className="w-48 shrink-0 rounded-lg bg-white p-2"><QrCode value={c.url!} label={t('Panel.qrLabel', { event: event.title })} className="block w-full" /></div>
          <div className="flex min-w-0 flex-col gap-3">
            <p className="text-sm text-muted">{t('Panel.how')}</p>
            <p className="break-all rounded bg-surface-2 px-3 py-2 font-mono text-xs" data-testid="check-in-url"><bdi dir="ltr">{c.url}</bdi></p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => { void navigator.clipboard?.writeText(c.url!).then(() => setCopied(true)); }}>{copied ? t('Panel.copied') : t('Panel.copy')}</Button>
              <Button variant="secondary" onClick={() => setPrinting(true)}>{t('Panel.print')}</Button>
              {confirmRotate ? (
                <>
                  <Button variant="danger" onClick={() => make.mutate(true)} disabled={make.isPending}>{t('Panel.rotateYes')}</Button>
                  <Button variant="ghost" onClick={() => setConfirmRotate(false)}>{t('Panel.keep')}</Button>
                </>
              ) : (
                <Button variant="ghost" onClick={() => setConfirmRotate(true)}>{t('Panel.rotate')}</Button>
              )}
            </div>
            {confirmRotate && <p className="text-sm text-muted">{t('Panel.rotateWarning')}</p>}
            {c.rotatedAt && <p className="text-xs text-muted">{t('Panel.rotatedAt', { when: fmtDateTime(c.rotatedAt) })}</p>}
          </div>
        </div>
      )}
      {error && <ErrorList errors={[error]} />}
      {c.token && (
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <h3 className="label-caps text-muted">{t('Panel.checkedIn', { count: people?.count ?? c.checkIns })}</h3>
          {people && people.checkIns.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {people.checkIns.map((p) => (
                <li key={p.member.id} className="flex items-center gap-3 text-sm">
                  <Avatar member={p.member} size="sm" shape="square" to={`/members/${p.member.handle}`} />
                  <Link to={`/members/${p.member.handle}`} className="font-medium hover:text-tungsten">{p.member.displayName}</Link>
                  <span className="text-muted">{fmtDateTime(p.checkedInAt, { hour: 'numeric', minute: '2-digit' })}</span>
                  <span className="text-xs text-muted">{p.source === 'card_app' ? t('Source.card_app') : t('Source.site')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">{t('Panel.nobodyYet')}</p>
          )}
          {people && people.cardShares > 0 && <p className="text-sm text-muted">{t('Panel.shares', { count: people.cardShares })}</p>}
        </div>
      )}
      {printing && c.url && <PrintSheet code={c} title={event.title} onDone={() => setPrinting(false)} />}
    </Card>
  );
}

/** A one-page sign for the door: the event, the QR code and how to check in. Mounted only while printing. */
function PrintSheet({ code, title, onDone }: { code: CheckInCode; title: string; onDone: () => void }) {
  const { t } = useT('engagement');
  useEffect(() => {
    const done = () => onDone();
    window.addEventListener('afterprint', done);
    const id = window.setTimeout(() => window.print(), 50);
    return () => { window.clearTimeout(id); window.removeEventListener('afterprint', done); };
  }, [onDone]);
  return createPortal(
    <div className="ifc-checkin-print">
      {/* i18n-ignore: CSS, not wording */}
      <style>{'.ifc-checkin-print{display:none} @media print { @page { size: letter portrait; margin: 0.6in; } body > *:not(.ifc-checkin-print){display:none !important} .ifc-checkin-print{display:flex;flex-direction:column;align-items:center;gap:24px;color:#000;background:#fff;font-family:var(--font-sans);text-align:center} }'}</style>
      <p style={{ fontSize: 18, letterSpacing: 2, textTransform: 'uppercase' }}>{t('Print.eyebrow')}</p>
      <h1 style={{ fontSize: 36, fontWeight: 700 }}>{title}</h1>
      <div style={{ width: '4.5in' }}><QrCode value={code.url!} label={t('Panel.qrLabel', { event: title })} /></div>
      <p style={{ fontSize: 20, maxWidth: '5.5in' }}>{t('Print.how')}</p>
      <p dir="ltr" style={{ fontSize: 12, wordBreak: 'break-all' }}>{code.url}</p>
    </div>,
    document.body,
  );
}
