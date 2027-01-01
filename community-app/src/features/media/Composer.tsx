import * as Dialog from '@radix-ui/react-dialog';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useId, useRef, useState } from 'react';
import { BACKEND, createPost, getStreamAdapter, isModuleOn, postableSpaces, uploadAdapterFor } from '@/core/api';
import { askQuestion, createPoll, POLL_LIMITS, pollProblems } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { MAX_POST_CHARS, validatePostContent } from '@/core/profile/postSchema';
import type { MockStill, PostMedia } from '@/core/types';
import { Avatar, Button, Icon, MockBadge } from '@/design-system';
import { keepEscapeInEditor, RichTextField } from '@/features/richtext';
import { formatBytes } from './uploadAdapter';
import { useUploads, type Attachment } from './useUploads';
import { audienceNote, type ComposerRoom } from './audienceNote';
import { inspectVideo } from './videoFrame';
import { IMAGE_LIMITS, optimizedPosterUrl, optimizeImage } from './imageOptimizer';
import { HumanCheck } from '@/features/services/HumanCheck';
import { useT } from '@/core/i18n';

/** A project's stage is saved in English (it's data); each language's name for it is in media.json (Stages.*). */
const STAGES = ['Development', 'Pre-production', 'Production', 'Post-production', 'Picture lock', 'Festival run', 'Released'];
const placeholder = (alt: string): MockStill => ({ from: '#4a3a1c', to: '#0b0b0d', alt });
/** How tall the post box starts (it grows with the words). Was 7rem; Joey asked for it taller, Nov 27. */
const COMPOSER_MIN_HEIGHT = '13rem';
const fieldClass = 'w-full border border-line bg-[var(--color-input)] px-3 py-2.5 text-sm placeholder:text-muted focus:border-tungsten focus:outline-none not-[select]:[unicode-bidi:plaintext]';

/** `room`: the Room the box was opened from, so it's in the picker even when the list of Rooms you can post in doesn't have it. */
export function ComposerDialog({ open, onOpenChange, defaultAudience, room }: { open: boolean; onOpenChange: (open: boolean) => void; defaultAudience?: string; room?: ComposerRoom }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm data-[state=open]:animate-[fade-in_200ms_ease-out]" />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={keepEscapeInEditor}
          className="fixed inset-0 z-50 flex flex-col overflow-y-auto border-line bg-surface data-[state=open]:animate-[sheet-in_280ms_cubic-bezier(0.22,1,0.36,1)] sm:inset-auto sm:left-1/2 sm:top-[6vh] sm:max-h-[88vh] sm:w-[min(720px,94vw)] sm:-translate-x-1/2 sm:border"
        >
          {open && <Composer defaultAudience={defaultAudience} room={room} onDone={() => onOpenChange(false)} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Composer({ defaultAudience, room, onDone }: { defaultAudience?: string; room?: ComposerRoom; onDone: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('media');
  const queryClient = useQueryClient();
  const canUploadVideo = isSuperAdmin(viewer);
  const uploads = useUploads({ allowVideo: canUploadVideo });
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState(defaultAudience ?? 'members');
  const [isProject, setIsProject] = useState(false);
  const [projectTitle, setProjectTitle] = useState('');
  const [stage, setStage] = useState(STAGES[2]!);
  const [videoInfo, setVideoInfo] = useState<{ durationSec: number; poster: string | null } | null>(null);
  const [customPoster, setCustomPoster] = useState<{ url: string; path?: string } | null>(null);
  const [posterError, setPosterError] = useState<string | null>(null);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  // Milestone 8: a poll or a question instead of an ordinary post.
  const [postKind, setPostKind] = useState<'post' | 'poll' | 'question'>('post');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [pollDays, setPollDays] = useState('0');
  const pollsOn = isModuleOn('polls');
  const [submitting, setSubmitting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const posterInput = useRef<HTMLInputElement>(null);
  const bodyId = useId();
  const audienceId = useId();
  const postable = postableSpaces(viewer);
  const spaces: ComposerRoom[] = room && !postable.some((s) => s.id === room.id) ? [...postable, room] : postable;
  const note = audienceNote(audience, spaces);
  // The upload-failure test switch is a Super Admin tool; members never see it (Joey, Nov 29).
  const showUploadTest = isSuperAdmin(viewer);


  const video = uploads.video;
  useEffect(() => {
    setVideoInfo(null);
    setCustomPoster(null);
    if (video) inspectVideo(video.previewUrl).then(setVideoInfo);
  }, [video?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function addFiles(list: FileList | null) {
    if (!list) return;
    uploads.add(Array.from(list), { simulateFailure: simulateFailure && showUploadTest });
    setSimulateFailure(false);
  }

  // On the live backend a post keeps only where its pictures are stored (readers get their own signed
  // links); local addresses (blob:) mean nothing outside this browser, so only the mock keeps them.
  const localOnly = BACKEND === 'mock';
  const picture = (a: Attachment) => (a.path ? { path: a.path } : { src: a.url });

  function buildMedia(): PostMedia | undefined {
    if (isProject) {
      const cover = uploads.images[0];
      return { kind: 'project', still: placeholder(projectTitle || t('Composer.projectUpdateAlt')), projectTitle: projectTitle.trim(), stage, ...(cover ? picture(cover) : {}) };
    }
    if (video) {
      return {
        kind: 'video',
        still: placeholder(video.alt || t('Composer.sharedVideoAlt')),
        durationSec: videoInfo?.durationSec ?? 0,
        captions: Boolean(uploads.captions),
        alt: video.alt,
        ...(video.streamUid ? { streamUid: video.streamUid } : {}),
        ...(customPoster?.path ? { posterPath: customPoster.path } : {}),
        ...(localOnly ? { src: video.url, posterSrc: customPoster?.url ?? videoInfo?.poster ?? undefined, captionsSrc: uploads.captions?.url } : {}),
      };
    }
    if (uploads.images.length) {
      return { kind: 'images', items: uploads.images.map((a) => ({ still: placeholder(a.alt), ...picture(a), alt: a.alt })) };
    }
    return undefined;
  }

  async function choosePoster(file: File) {
    setPosterError(null);
    if (localOnly) return setCustomPoster({ url: await optimizedPosterUrl(file) });
    try {
      const { file: optimized } = await optimizeImage(file, IMAGE_LIMITS.poster);
      const uploaded = await uploadAdapterFor({ purpose: 'poster' }).upload(optimized, {});
      setCustomPoster({ url: uploaded.url, path: uploaded.path });
    } catch (e) {
      setPosterError(e instanceof Error ? e.message : t('Composer.posterFailed'));
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const media = buildMedia();
    const problems = validatePostContent(body, media);
    if (uploads.uploading) problems.push(t('Composer.waitUploads'));
    if (uploads.failed) problems.push(t('Composer.fixFailed'));
    const closesAt = postKind === 'poll' && pollDays !== '0' ? new Date(Date.now() + Number(pollDays) * 86_400_000).toISOString() : null;
    if (postKind === 'poll') problems.push(...pollProblems(pollOptions, closesAt));
    if (postKind === 'question' && !body.trim()) problems.push(t('Composer.writeQuestion'));
    if (problems.length) return setErrors(problems);
    setSubmitting(true);
    const result = await createPost(viewer, { body, media, audience });
    if (result.ok && postKind !== 'post') {
      const extra = postKind === 'poll' ? await createPoll(viewer, result.value.id, pollOptions, closesAt) : await askQuestion(viewer, result.value.id);
      if (!extra.ok) { setSubmitting(false); return setErrors([t(postKind === 'poll' ? 'Composer.pollFailed' : 'Composer.questionFailed', { error: extra.errors[0] ?? t('Composer.tryAgain') })]); }
    }
    setSubmitting(false);
    if (!result.ok) return setErrors(result.errors);
    await queryClient.invalidateQueries({ queryKey: ['feed'] });
    await queryClient.invalidateQueries({ queryKey: ['space'] });
    onDone();
  }

  if (!viewer.member) return null;
  const canPost = !submitting && !uploads.uploading && (body.trim().length > 0 || uploads.items.length > 0 || isProject);

  return (
    <form onSubmit={submit} noValidate className="flex min-h-full flex-col">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface px-5 py-4">
        <Dialog.Title className="min-w-0 break-words font-display text-3xl">{t('Composer.title')}</Dialog.Title>
        <Dialog.Close className="grid size-10 shrink-0 place-items-center text-muted hover:text-text" aria-label={t('Composer.close')}>✕</Dialog.Close>
      </header>

      <div className="flex flex-1 flex-col gap-5 px-5 py-5">
        <div className="flex items-start gap-3">
          <Avatar member={viewer.member} />
          {/* The writing area: a lighter box than the card so it's easy to find and see (Joey, Nov 27), and tall
              enough for a few paragraphs before it grows. */}
          <div data-testid="composer-body" className="min-w-0 flex-1 border border-field-line bg-field px-3 pt-2 pb-1.5 transition-colors focus-within:border-tungsten">
            <label id={bodyId} className="sr-only">{t('Composer.bodyLabel')}</label>
            <RichTextField
              labelId={bodyId}
              value={body}
              onChange={setBody}
              maxLength={MAX_POST_CHARS}
              placeholder={t('Composer.bodyPlaceholder')}
              variant="full"
              bare
              minHeight={COMPOSER_MIN_HEIGHT}
            />
          </div>
        </div>

        {/* Drop zone: also fully usable with the Choose files button. */}
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}
          className={clsx('flex flex-col items-center gap-3 border border-dashed px-4 py-6 text-center transition', dragging ? 'border-tungsten bg-tungsten-soft' : 'border-line')}
        >
          <Icon name="plus" className="size-6 text-tungsten" />
          <p className="text-sm">{t('Composer.dragHere')}</p>
          <Button type="button" variant="secondary" onClick={() => fileInput.current?.click()}>{t('Composer.chooseFiles')}</Button>
          <input
            ref={fileInput}
            type="file"
            multiple
            accept={canUploadVideo ? 'image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/quicktime,video/webm,.vtt' : 'image/jpeg,image/png,image/webp,image/gif,image/avif'}
            className="sr-only"
            tabIndex={-1}
            aria-label={t('Composer.chooseFilesLabel')}
            onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
          />
          <p className="text-xs text-muted">
            {canUploadVideo ? t('Composer.limitsVideo') : t('Composer.limitsImages')}
          </p>
          {!canUploadVideo && <p className="max-w-md text-xs text-muted">{t('Composer.embedHint')}</p>}
          {localOnly && <MockBadge>{t('Composer.mockUpload')}</MockBadge>}
          {canUploadVideo && !getStreamAdapter().connected && (
            <div className="flex max-w-md flex-col items-center gap-1">
              <MockBadge>{getStreamAdapter().label}</MockBadge>
              <p className="text-xs text-muted">{t('Composer.streamHint')}</p>
            </div>
          )}
        </div>

        {uploads.rejections.length > 0 && (
          <ul role="alert" className="flex flex-col gap-1 text-sm text-danger">{uploads.rejections.map((r) => <li key={r}>{r}</li>)}</ul>
        )}

        {uploads.items.length > 0 && (
          <ul className="flex flex-col gap-3" aria-label={t('Composer.attached')}>
            {uploads.items.map((a) => (
              <AttachmentRow key={a.id} att={a} onAlt={(v) => uploads.setAlt(a.id, v)} onRetry={() => uploads.retry(a.id)} onRemove={() => uploads.remove(a.id)} />
            ))}
          </ul>
        )}

        {video && (
          <fieldset className="border border-line p-4">
            <legend className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('Composer.thumbnail')}</legend>
            <div className="flex flex-wrap items-center gap-4">
              {customPoster?.url ?? videoInfo?.poster ? (
                <img src={customPoster?.url ?? videoInfo?.poster ?? ''} alt={t('Composer.chosenThumbnail')} className="h-20 w-36 object-cover" />
              ) : (
                <div className="grid h-20 w-36 place-items-center bg-surface-2 p-1 text-center text-[11px] text-muted">{videoInfo ? t('Composer.noFrame') : t('Composer.readingFrame')}</div>
              )}
              <div className="flex min-w-0 flex-col gap-2 text-sm">
                <p className="text-muted">{customPoster ? t('Composer.usingCustom') : t('Composer.usingFrame')}</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="secondary" className="px-3 py-2" onClick={() => posterInput.current?.click()}>{t('Composer.uploadStill')}</Button>
                  {customPoster && <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => setCustomPoster(null)}>{t('Composer.useFrame')}</Button>}
                </div>
                <input
                  ref={posterInput}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  className="sr-only"
                  tabIndex={-1}
                  aria-label={t('Composer.chooseThumbnail')}
                  onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void choosePoster(f); }}
                />
                {posterError && <p role="alert" className="text-xs text-danger">{posterError}</p>}
              </div>
            </div>
            <p className="mt-3 text-xs text-muted">{uploads.captions ? t('Composer.captionsAttached') : t('Composer.noCaptions')}</p>
          </fieldset>
        )}

        {pollsOn && (
          <fieldset className="border border-line p-4">
            <legend className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('Composer.kind')}</legend>
            <div className="flex flex-wrap gap-4 text-sm">
              {(['post', 'poll', 'question'] as const).map((k) => (
                <label key={k} className="flex items-center gap-2">
                  <input type="radio" name="post-kind" value={k} checked={postKind === k} onChange={() => setPostKind(k)} className="size-4 accent-[var(--color-tungsten)]" />{t(`Composer.kinds.${k}`)}
                </label>
              ))}
            </div>
            {postKind === 'question' && <p className="mt-2 text-xs text-muted">{t('Composer.questionHint')}</p>}
            {postKind === 'poll' && (
              <div className="mt-3 flex flex-col gap-2">
                {pollOptions.map((o, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      value={o} maxLength={POLL_LIMITS.maxLabel} aria-label={t('Composer.choice', { n: i + 1 })} placeholder={t('Composer.choice', { n: i + 1 })}
                      onChange={(e) => setPollOptions((list) => list.map((x, j) => (j === i ? e.target.value : x)))}
                      className={fieldClass}
                    />
                    {pollOptions.length > POLL_LIMITS.minOptions && (
                      <button type="button" className="px-2 text-muted hover:text-text" aria-label={t('Composer.removeChoice', { n: i + 1 })} onClick={() => setPollOptions((list) => list.filter((_, j) => j !== i))}>✕</button>
                    )}
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {pollOptions.length < POLL_LIMITS.maxOptions
                    ? <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => setPollOptions((list) => [...list, ''])}>{t('Composer.addChoice')}</Button>
                    : <span className="text-xs text-muted">{t('Composer.maxChoices', { count: POLL_LIMITS.maxOptions })}</span>}
                  <label className="flex items-center gap-2 text-xs text-muted">{t('Composer.closes')}
                    <select value={pollDays} onChange={(e) => setPollDays(e.target.value)} className="border border-line bg-[var(--color-input)] px-2 py-1.5 text-sm text-text">
                      <option value="0">{t('Composer.never')}</option><option value="1">{t('Composer.inDays', { count: 1 })}</option><option value="3">{t('Composer.inDays', { count: 3 })}</option><option value="7">{t('Composer.inAWeek')}</option><option value="30">{t('Composer.inDays', { count: 30 })}</option>
                    </select>
                  </label>
                </div>
              </div>
            )}
          </fieldset>
        )}

        <fieldset className="border border-line p-4">
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" checked={isProject} disabled={Boolean(video)} onChange={(e) => setIsProject(e.target.checked)} className="size-4 accent-[var(--color-tungsten)]" />
            {t('Composer.isProject')}
            {video && <span className="text-xs text-muted">{t('Composer.notWithVideo')}</span>}
          </label>
          {isProject && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('Composer.projectTitle')}
                <input value={projectTitle} onChange={(e) => setProjectTitle(e.target.value)} className={clsx(fieldClass, 'mt-1 normal-case tracking-normal')} />
              </label>
              <label className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('Composer.stage')}
                <select value={stage} onChange={(e) => setStage(e.target.value)} className={clsx(fieldClass, 'mt-1 normal-case tracking-normal')}>
                  {STAGES.map((s) => <option key={s} value={s}>{t(`Stages.${s}`)}</option>)}
                </select>
              </label>
              {uploads.images.length > 0 && <p className="text-xs text-muted sm:col-span-2">{t('Composer.firstImageCover')}</p>}
            </div>
          )}
        </fieldset>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor={audienceId} className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('Composer.audience')}</label>
            <select id={audienceId} value={audience} onChange={(e) => setAudience(e.target.value)} className="min-w-0 max-w-full border border-line bg-[var(--color-input)] px-3 py-2 text-sm focus:border-tungsten focus:outline-none">
              <option value="public">{t('Composer.audiencePublic')}</option>
              <option value="members">{t('Composer.audienceMembers')}</option>
              {spaces.length > 0 && (
                <optgroup label={t('Composer.audienceSpaces')}>
                  {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </optgroup>
              )}
            </select>
          </div>
          {showUploadTest && <label className="flex items-center gap-2 text-xs text-muted">
            <input type="checkbox" checked={simulateFailure} onChange={(e) => setSimulateFailure(e.target.checked)} className="size-3.5 accent-[var(--color-tungsten)]" />
            {t('Composer.simulateFailure')}
          </label>}
        </div>

        <HumanCheck action="post" />
        {errors.length > 0 && (
          <ul role="alert" className="border border-danger/50 bg-danger/10 p-3 text-sm text-text/90">{errors.map((er) => <li key={er}>{er}</li>)}</ul>
        )}
      </div>

      <footer className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-line bg-surface px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p className="min-w-0 text-xs text-muted">{uploads.uploading ? t('Composer.uploadingNote') : t(note.key, { room: note.room })}</p>
        <Button type="submit" disabled={!canPost} className="shrink-0">{submitting ? t('Composer.posting') : t('common:post')}</Button>
      </footer>
    </form>
  );
}

function AttachmentRow({ att, onAlt, onRetry, onRemove }: { att: Attachment; onAlt: (v: string) => void; onRetry: () => void; onRemove: () => void }) {
  const { t } = useT('media');
  const altId = useId();
  const pct = Math.round(att.progress * 100);
  return (
    <li className="flex gap-3 border border-line p-3">
      <div className="size-20 shrink-0 overflow-hidden bg-surface-2">
        {att.kind === 'image' && <img src={att.previewUrl} alt="" className="h-full w-full object-cover" />}
        {att.kind === 'video' && <video src={att.previewUrl} muted preload="metadata" className="h-full w-full object-cover" aria-hidden />}
        {att.kind === 'captions' && <span className="grid h-full place-items-center"><Icon name="cc" className="size-6 text-muted" /></span>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="truncate text-sm font-medium">{att.file.name}</p>
          <button type="button" onClick={onRemove} className="shrink-0 text-xs text-muted hover:text-danger">
            {att.status === 'uploading' ? t('common:cancel') : t('common:remove')}<span className="sr-only"> {att.file.name}</span>
          </button>
        </div>
        <p className="text-xs text-muted">{formatBytes(att.file.size)} · {t(`AttachmentRow.kinds.${att.kind}`)}</p>
        {att.optimized && (
          <p className="text-[11px] text-muted">
            {t('AttachmentRow.optimised', { before: formatBytes(att.optimized.before), after: formatBytes(att.optimized.after), size: att.optimized.width ? `, ${att.optimized.width} × ${att.optimized.height}` : '' })}
          </p>
        )}

        {att.status === 'uploading' && (
          <div className="mt-2">
            <div role="progressbar" aria-label={t('AttachmentRow.uploading', { name: att.file.name })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-1 w-full bg-line">
              <div className="h-full bg-tungsten transition-[width] duration-150" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-1 text-[11px] text-muted">{pct}%</p>
          </div>
        )}
        {att.status === 'error' && (
          <div role="alert" className="mt-2 flex flex-wrap items-center gap-3 text-xs">
            <span className="text-danger">{att.error}</span>
            <button type="button" onClick={onRetry} className="label-caps text-tungsten hover:underline">{t('AttachmentRow.retry')}</button>
          </div>
        )}
        {att.status === 'done' && att.kind !== 'captions' && <p className="mt-1 text-[11px] text-success">{t('AttachmentRow.ready')}</p>}

        {att.kind !== 'captions' && (
          <div className="mt-2">
            <label htmlFor={altId} className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
              {t(att.kind === 'video' ? 'AttachmentRow.describeVideo' : 'AttachmentRow.describeImage')} <span className="text-tungsten">*</span>
            </label>
            <input id={altId} value={att.alt} onChange={(e) => onAlt(e.target.value)} placeholder={t('AttachmentRow.altPlaceholder')} className={clsx(fieldClass, 'mt-1')} />
          </div>
        )}
      </div>
    </li>
  );
}
