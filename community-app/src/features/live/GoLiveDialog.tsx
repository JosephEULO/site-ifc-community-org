import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { liveAccess, otherLiveLink, startSession } from '@/core/live';
import { liveEmbedFromUrl } from '@/core/richtext';
import { useViewer } from '@/core/auth/useViewer';
import { fmtNumber, useT } from '@/core/i18n';
import { Button } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { useAdminMutation } from '@/features/admin/useAdminMutation';

/**
 * Go live in a Space: paste a stream or meeting link, or (once camera Live is switched on) use the camera. With the Other
 * provider the camera option becomes "any https link": HLS streams and video files play here, anything else gets a
 * "Join live" button (the page never frames a site it doesn't know).
 */
export function GoLiveDialog({ spaceId, spaceName, onClose }: { spaceId: string; spaceName: string; onClose: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('live');
  const navigate = useNavigate();
  const ids = { link: useId(), title: useId(), about: useId(), kind: useId() };
  const { data: access } = useQuery({ queryKey: ['live-access', spaceId, viewer.member?.id], queryFn: () => liveAccess(viewer, spaceId) });
  const [kind, setKind] = useState<'link' | 'camera' | 'other'>('link');
  const [link, setLink] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const go = useAdminMutation(() => startSession(viewer, { spaceId, kind, link, title, description }), (id) => navigate(`/live/${id}`));
  const info = link.trim() ? liveEmbedFromUrl(link) : null;
  const other = access?.cameraProvider === 'other';
  const otherInfo = kind === 'other' && link.trim() && !info ? otherLiveLink(link) : null;
  const cameraOk = Boolean(access?.goLiveCamera && access.cameraConnected && (other || (access.cameraMinutesLeft > 0 && !access.cameraAtCap)));
  const cameraNote = !access?.goLiveCamera ? (other ? t('GoLiveDialog.cantHostOther') : t('GoLiveDialog.cantHostCamera'))
    : !access.cameraConnected ? (other ? t('GoLiveDialog.offOther') : t('GoLiveDialog.offCamera'))
    : other ? t('GoLiveDialog.anyLink')
    : access.cameraAtCap ? t('GoLiveDialog.videoUsed')
    : access.cameraMinutesLeft <= 0 ? t('GoLiveDialog.minutesUsed') : t('GoLiveDialog.minutesLeft', { count: access.cameraMinutesLeft, minutes: fmtNumber(access.cameraMinutesLeft) });
  const known = info ? (info.player === 'join' ? t('GoLiveDialog.joinButton', { site: info.site }) : t('GoLiveDialog.playsHere', { site: info.site })) : null;
  const hint = kind === 'other' && link.trim()
    ? (known
      ?? (!otherInfo ? t('GoLiveDialog.fullLink')
      : otherInfo.kind === 'embed' ? (otherInfo.provider === 'hls' ? t('GoLiveDialog.hls') : t('GoLiveDialog.videoFile'))
      : t('GoLiveDialog.unknownSite')))
    : known ?? t('GoLiveDialog.paste');
  return (
    <AdminDialog title={t('GoLiveDialog.title', { space: spaceName })} description={t('GoLiveDialog.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); go.run(undefined); }}>
        <fieldset className="flex flex-col gap-2">
          <legend className={labelClass}>{t('GoLiveDialog.how')}</legend>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name={ids.kind} checked={kind === 'link'} onChange={() => setKind('link')} /> {t('GoLiveDialog.kindLink')}</label>
          {other
            ? <label className="flex flex-wrap items-center gap-2 text-sm"><input type="radio" name={ids.kind} checked={kind === 'other'} disabled={!cameraOk} onChange={() => setKind('other')} /> {t('GoLiveDialog.kindOther')} <span className="text-xs text-muted">({cameraNote})</span></label>
            : <label className="flex flex-wrap items-center gap-2 text-sm"><input type="radio" name={ids.kind} checked={kind === 'camera'} disabled={!cameraOk} onChange={() => setKind('camera')} /> {t('GoLiveDialog.kindCamera')} <span className="text-xs text-muted">({cameraNote})</span></label>}
        </fieldset>
        {kind !== 'camera' && (
          <label htmlFor={ids.link} className={labelClass}>
            {t('GoLiveDialog.link')}
            <input id={ids.link} className={inputClass} value={link} onChange={(e) => setLink(e.target.value)} placeholder={/* i18n-ignore */ kind === 'other' ? 'https://…' : 'https://www.youtube.com/live/…'} inputMode="url" />
            <span className="normal-case tracking-normal font-normal">{hint}</span>
          </label>
        )}
        <label htmlFor={ids.title} className={labelClass}>{t('GoLiveDialog.sessionTitle')}<input id={ids.title} className={inputClass} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></label>
        <label htmlFor={ids.about} className={labelClass}>{t('GoLiveDialog.about')}<textarea id={ids.about} className={inputClass} rows={3} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <Errors errors={go.errors} />
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
          <Button type="submit" disabled={go.pending}>{t('GoLiveDialog.goLive')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
