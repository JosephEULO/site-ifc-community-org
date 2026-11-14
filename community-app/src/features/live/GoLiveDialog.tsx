import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { liveAccess, otherLiveLink, startSession } from '@/core/live';
import { liveEmbedFromUrl, SUPPORTED_LIVE_SITES } from '@/core/richtext';
import { useViewer } from '@/core/auth/useViewer';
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
  const cameraOk = Boolean(access?.goLiveCamera && access.cameraConnected && (other || access.cameraMinutesLeft > 0));
  const cameraNote = !access?.goLiveCamera ? `You can’t host ${other ? 'other links' : 'Live from the camera'} here.`
    : !access.cameraConnected ? `Not connected yet: ${other ? 'other links are' : 'camera Live is'} switched off.`
    : other ? 'Any https stream or meeting link.'
    : access.cameraMinutesLeft <= 0 ? 'This month’s camera minutes are used up.' : `${access.cameraMinutesLeft.toLocaleString()} camera minutes left this month.`;
  const hint = kind === 'other' && link.trim()
    ? (info ? (info.player === 'join' ? `${info.site}: members get a “Join live” button.` : `${info.site}: plays here, inside the community.`)
      : !otherInfo ? 'Use a full https link, like https://example.com/live.'
      : otherInfo.kind === 'embed' ? (otherInfo.provider === 'hls' ? 'A live stream (HLS): plays here, inside the community.' : 'A video file: plays here, inside the community.')
      : 'Members get a “Join live” button that opens it in a new tab. Sites the community doesn’t know aren’t shown inside the page, so they can’t pass themselves off as the Collective.')
    : info ? (info.player === 'join' ? `${info.site}: members get a “Join live” button.` : `${info.site}: plays here, inside the community.`) : `Paste a link from ${SUPPORTED_LIVE_SITES}.`;
  return (
    <AdminDialog title={`Go live in ${spaceName}`} description="Members of this Space are told you’re live, under their notification settings. Only people who can see this Space can watch or join." onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); go.run(undefined); }}>
        <fieldset className="flex flex-col gap-2">
          <legend className={labelClass}>How you’re going live</legend>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name={ids.kind} checked={kind === 'link'} onChange={() => setKind('link')} /> A stream or meeting link</label>
          {other
            ? <label className="flex items-center gap-2 text-sm"><input type="radio" name={ids.kind} checked={kind === 'other'} disabled={!cameraOk} onChange={() => setKind('other')} /> Another link <span className="text-xs text-muted">({cameraNote})</span></label>
            : <label className="flex items-center gap-2 text-sm"><input type="radio" name={ids.kind} checked={kind === 'camera'} disabled={!cameraOk} onChange={() => setKind('camera')} /> From my camera <span className="text-xs text-muted">({cameraNote})</span></label>}
        </fieldset>
        {kind !== 'camera' && (
          <label htmlFor={ids.link} className={labelClass}>
            Link
            <input id={ids.link} className={inputClass} value={link} onChange={(e) => setLink(e.target.value)} placeholder={kind === 'other' ? 'https://…' : 'https://www.youtube.com/live/…'} inputMode="url" />
            <span className="normal-case tracking-normal font-normal">{hint}</span>
          </label>
        )}
        <label htmlFor={ids.title} className={labelClass}>Title<input id={ids.title} className={inputClass} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></label>
        <label htmlFor={ids.about} className={labelClass}>What it’s about (optional)<textarea id={ids.about} className={inputClass} rows={3} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <Errors errors={go.errors} />
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={go.pending}>Go live</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
