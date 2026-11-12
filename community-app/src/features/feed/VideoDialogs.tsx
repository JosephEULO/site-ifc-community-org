import { useEffect, useId, useState } from 'react';
import { deletePostVideo, replacePostVideo } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import type { Post } from '@/core/types';
import { Button, MockBadge } from '@/design-system';
import { AdminDialog, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { validateFile, isVideoFile } from '@/features/media/uploadAdapter';
import { inspectVideo } from '@/features/media/videoFrame';

/**
 * Replace a post's video with another file (moderators and the super-admin, Joey 2026-11-12).
 * Not connected yet: Cloudflare Stream. The file stays in this browser until Stream is switched on.
 */
export function ReplaceVideoDialog({ post, authorName, onDone, onClose }: { post: Post; authorName: string; onDone: (p: Post) => void; onClose: () => void }) {
  const { viewer } = useViewer();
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
    const problem = validateFile(f, { allowVideo: true }) ?? (isVideoFile(f) ? null : `${f.name}: choose an MP4, MOV or WebM video.`);
    if (problem) return setError(problem);
    if (url) URL.revokeObjectURL(url);
    setFile(f);
    setUrl(URL.createObjectURL(f));
    setInfo(null);
  };

  return (
    <AdminDialog title="Replace video" description={`The new video takes the place of the one on ${authorName}'s post. The change goes in the audit log.`} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        if (!file || !url) return setError('Choose a video first.');
        setSaving(true);
        const result = await replacePostVideo(viewer, post.id, { src: url, alt, durationSec: info?.durationSec ?? 0, posterSrc: info?.poster ?? undefined });
        setSaving(false);
        if (!result.ok) return setError(result.errors[0] ?? 'Something went wrong.');
        onDone(result.value);
      }}>
        <label htmlFor={fileId} className={labelClass}>
          New video
          <input id={fileId} type="file" accept="video/mp4,video/quicktime,video/webm" onChange={(e) => pick(e.target.files?.[0])} className={inputClass} />
        </label>
        <MockBadge className="self-start">Not connected yet: Cloudflare Stream</MockBadge>
        {url && <video src={url} muted preload="metadata" className="aspect-video w-full bg-black" aria-label="Preview of the new video" />}
        <label className={labelClass}>
          Describe the video (alt text)
          <input value={alt} onChange={(e) => setAlt(e.target.value)} className={inputClass} maxLength={250} />
        </label>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving || !file}>{saving ? 'Replacing…' : 'Replace video'}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}

/** Deleting is for good, so it asks first. */
export function DeleteVideoDialog({ post, authorName, onDone, onClose }: { post: Post; authorName: string; onDone: (p: Post) => void; onClose: () => void }) {
  const { viewer } = useViewer();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <AdminDialog title="Delete this video for good?" description={`The video on ${authorName}'s post is deleted and can't be put back. The post's words stay. To take it down for now instead, use Remove video.`} onClose={onClose}>
      {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
      <div className="mt-6 flex justify-end gap-3">
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="button" disabled={saving} onClick={async () => {
          setSaving(true);
          const result = await deletePostVideo(viewer, post.id);
          setSaving(false);
          if (!result.ok) return setError(result.errors[0] ?? 'Something went wrong.');
          onDone(result.value);
        }}>{saving ? 'Deleting…' : 'Delete video'}</Button>
      </div>
    </AdminDialog>
  );
}
