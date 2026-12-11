import { useEffect, useId, useState } from 'react';
import { deletePostVideo, replacePostVideo } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import type { Post } from '@/core/types';
import { Button, MockBadge } from '@/design-system';
import { AdminDialog, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { validateFile, isVideoFile } from '@/features/media/uploadAdapter';
import { inspectVideo } from '@/features/media/videoFrame';
import { useT } from '@/core/i18n';

/**
 * Replace a post's video with another file (moderators and the super-admin, Joey 2026-11-12).
 * Not connected yet: Cloudflare Stream. The file stays in this browser until Stream is switched on.
 */
export function ReplaceVideoDialog({ post, authorName, onDone, onClose }: { post: Post; authorName: string; onDone: (p: Post) => void; onClose: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('feed');
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const current = post.media?.kind === 'video' ? post.media : post.removedMedia?.kind === 'video' ? post.removedMedia : undefined;
  const [alt, setAlt] = useState(current?.alt ?? '');
  const [info, setInfo] = useState<{ durationSec: number; poster: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!url) return;
    let live = true;
    inspectVideo(url).then((i) => { if (live) setInfo(i); });
    return () => { live = false; };
  }, [url]);

  const pick = (f: File | undefined) => {
    setError(null);
    if (!f) return;
    const problem = validateFile(f, { allowVideo: true }) ?? (isVideoFile(f) ? null : t('ReplaceVideoDialog.notVideo', { name: f.name }));
    if (problem) return setError(problem);
    if (url) URL.revokeObjectURL(url);
    setFile(f);
    setUrl(URL.createObjectURL(f));
    setInfo(null);
  };

  return (
    <AdminDialog title={t('ReplaceVideoDialog.title')} description={t('ReplaceVideoDialog.description', { name: authorName })} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        if (!file || !url) return setError(t('ReplaceVideoDialog.chooseFirst'));
        setSaving(true);
        const result = await replacePostVideo(viewer, post.id, { src: url, alt, durationSec: info?.durationSec ?? 0, posterSrc: info?.poster ?? undefined });
        setSaving(false);
        if (!result.ok) return setError(result.errors[0] ?? t('PostCard.failed'));
        onDone(result.value);
      }}>
        <label htmlFor={fileId} className={labelClass}>
          {t('ReplaceVideoDialog.newVideo')}
          <input id={fileId} type="file" accept="video/mp4,video/quicktime,video/webm" onChange={(e) => pick(e.target.files?.[0])} className={inputClass} />
        </label>
        <MockBadge className="self-start">{t('ReplaceVideoDialog.notConnected')}</MockBadge>
        {url && <video src={url} muted preload="metadata" className="aspect-video w-full bg-black" aria-label={t('ReplaceVideoDialog.preview')} />}
        <label className={labelClass}>
          {t('ReplaceVideoDialog.alt')}
          <input value={alt} onChange={(e) => setAlt(e.target.value)} className={inputClass} maxLength={250} />
        </label>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
          <Button type="submit" disabled={saving || !file}>{saving ? t('ReplaceVideoDialog.replacing') : t('PostMenu.replaceVideo')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}

/** Deleting is for good, so it asks first. */
export function DeleteVideoDialog({ post, authorName, onDone, onClose }: { post: Post; authorName: string; onDone: (p: Post) => void; onClose: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('feed');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <AdminDialog title={t('DeleteVideoDialog.title')} description={t('DeleteVideoDialog.description', { name: authorName })} onClose={onClose}>
      {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
        <Button type="button" disabled={saving} onClick={async () => {
          setSaving(true);
          const result = await deletePostVideo(viewer, post.id);
          setSaving(false);
          if (!result.ok) return setError(result.errors[0] ?? t('PostCard.failed'));
          onDone(result.value);
        }}>{saving ? t('DeleteVideoDialog.deleting') : t('PostMenu.deleteVideo')}</Button>
      </div>
    </AdminDialog>
  );
}
