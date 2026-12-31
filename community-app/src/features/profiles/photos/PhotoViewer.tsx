/**
 * The photo viewer: one photo at a time, with its details beside it. Swipe, the arrow buttons, the arrow keys and the row of
 * small pictures all move through the collection that is open. On a folded-open phone the photo and its details each take one
 * side of the fold; on a phone held upright the details go under the photo.
 */
import * as Dialog from '@radix-ui/react-dialog';
import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { fmtDate, useT } from '@/core/i18n';
import { isSuperAdmin } from '@/core/permissions';
import type { WriteResult } from '@/core/profile/schema';
import { changePhoto, PHOTO_COLLECTIONS, removePhoto, reportPhoto, setPhotoOrder, type PhotoCollection, type PhotoDetails, type ProfilePhoto } from '@/core/profilePhotos';
import { useAfterWrite } from '@/core/useAfterWrite';
import { Button, Icon } from '@/design-system';
import { Errors, inputClass } from '@/features/admin/AdminDialog';
import { ReportDialog } from '@/features/moderation/ReportDialog';
import { PhotoFields } from './PhotoFields';
import { PhotoPicture } from './PhotoPicture';
import { usePhotoName } from './useProfilePhotos';

export type PhotoFilter = PhotoCollection | 'all';
const SWIPE = 48;
const round = 'grid size-11 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80 disabled:opacity-30';
const small = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line px-3 text-sm font-medium hover:border-tungsten disabled:opacity-40';

export function PhotoViewer({ photos, startId, filter: startFilter = 'all', ownerName, isOwner, onClose }: {
  photos: ProfilePhoto[]; startId: string; filter?: PhotoFilter; ownerName: string; isOwner: boolean; onClose: () => void;
}) {
  const { t } = useT('mod_profile_photos');
  const nameOf = usePhotoName();
  const [filter, setFilter] = useState<PhotoFilter>(startFilter);
  const [id, setId] = useState(startId);
  const [editing, setEditing] = useState(false);
  const place = useRef(0);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const strip = useRef<HTMLUListElement>(null);

  // A collection that has just lost its last photo falls back to all of them.
  const inFilter = photos.filter((p) => filter === 'all' || p.collection === filter);
  const list = inFilter.length ? inFilter : photos;
  const found = list.findIndex((p) => p.id === id);
  // The open photo went away (removed, reported, or moved to another collection): the one that took its place shows.
  const index = found >= 0 ? found : Math.min(place.current, list.length - 1);
  const photo = list[index];
  useEffect(() => { place.current = Math.max(0, index); }, [index]);
  useEffect(() => { if (!photo) onClose(); }, [photo, onClose]);
  useEffect(() => { strip.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' }); }, [photo?.id]);
  if (!photo) return null;

  const go = (n: number) => { const next = list[index + n]; if (next && !editing) setId(next.id); };
  const collections = PHOTO_COLLECTIONS.filter((c) => photos.some((p) => p.collection === c));

  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/90" />
        <Dialog.Content data-theme="dark" data-photo-viewer aria-describedby={undefined}
          onKeyDown={(e) => {
            if ((e.target as HTMLElement).closest('input, textarea, select, [role=dialog]:not([data-photo-viewer])')) return;
            if (e.key === 'ArrowLeft') go(-1);
            if (e.key === 'ArrowRight') go(1);
          }}
          className="fixed inset-0 z-50 flex flex-col bg-ink pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-text focus:outline-none">
          <Dialog.Title className="sr-only">{t('viewer.title', { name: ownerName })}</Dialog.Title>
          <header className="flex shrink-0 items-center gap-3 border-b border-line px-3 py-2 sm:px-4">
            <select aria-label={t('viewer.collection')} value={inFilter.length ? filter : 'all'} disabled={editing} onChange={(e) => {
              const next = e.target.value as PhotoFilter;
              setFilter(next);
              if (next !== 'all' && photo.collection !== next) setId(photos.find((p) => p.collection === next)?.id ?? photo.id);
            }} className={clsx(inputClass, 'min-h-11 !w-auto min-w-0 max-w-[55%] rounded-lg')}>
              <option value="all">{t('section.all')}</option>
              {collections.map((c) => <option key={c} value={c}>{t(`collections.${c}`)}</option>)}
            </select>
            <p role="status" className="whitespace-nowrap text-sm text-text/85">{t('viewer.place', { n: index + 1, total: list.length })}</p>
            <Dialog.Close aria-label={t('common:close')} className="ms-auto grid size-11 shrink-0 place-items-center rounded-full text-2xl leading-none hover:bg-surface-2"><span aria-hidden>×</span></Dialog.Close>
          </header>

          <div className={clsx(
            'grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] sm:grid-cols-2 sm:grid-rows-1 lg:grid-cols-[minmax(0,1fr)_23rem]',
            // Opened flat across a hinge: half each, side by side or one above the other, with the hinge between them.
            '[@media(horizontal-viewport-segments:2)]:!grid-cols-[env(viewport-segment-width_0_0,50%)_minmax(0,1fr)] [@media(horizontal-viewport-segments:2)]:!grid-rows-1',
            '[@media(vertical-viewport-segments:2)]:!grid-cols-1 [@media(vertical-viewport-segments:2)]:!grid-rows-2',
          )}>
            <div className="flex min-h-0 min-w-0 flex-col">
              <div className="relative min-h-0 flex-1 touch-pan-y bg-black"
                onTouchStart={(e) => { const p = e.touches[0]; touch.current = e.touches.length === 1 && p ? { x: p.clientX, y: p.clientY } : null; }}
                onTouchEnd={(e) => {
                  const from = touch.current, p = e.changedTouches[0];
                  touch.current = null;
                  if (!from || !p) return;
                  const dx = p.clientX - from.x;
                  if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(p.clientY - from.y) * 1.5) go(dx < 0 ? 1 : -1);
                }}>
                <PhotoPicture key={photo.id} photo={photo} alt={nameOf(photo, index + 1)} eager className="absolute inset-0 size-full object-contain" />
                {list.length > 1 && (
                  <>
                    <button type="button" className={clsx(round, 'absolute start-2 top-1/2 -translate-y-1/2')} disabled={index === 0 || editing} onClick={() => go(-1)} aria-label={t('viewer.previous')}><Icon name="chevron" className="size-5 rotate-90" /></button>
                    <button type="button" className={clsx(round, 'absolute end-2 top-1/2 -translate-y-1/2')} disabled={index === list.length - 1 || editing} onClick={() => go(1)} aria-label={t('viewer.next')}><Icon name="chevron" className="size-5 -rotate-90" /></button>
                  </>
                )}
              </div>
              {list.length > 1 && (
                <ul ref={strip} aria-label={t('viewer.strip')} className="flex shrink-0 gap-2 overflow-x-auto px-3 py-2 short:hidden">
                  {list.map((p, i) => (
                    <li key={p.id} className="shrink-0">
                      <button type="button" disabled={editing} aria-current={p.id === photo.id} aria-label={nameOf(p, i + 1)} onClick={() => setId(p.id)}
                        className={clsx('block h-12 w-16 overflow-hidden rounded-md border-2', p.id === photo.id ? 'border-tungsten' : 'border-transparent opacity-70 hover:opacity-100')}>
                        <PhotoPicture photo={p} alt="" className="size-full object-cover" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <PhotoPanel key={photo.id} photo={photo} photos={photos} before={list[index - 1]?.id} after={list[index + 1]?.id} ownerName={ownerName} isOwner={isOwner} editing={editing} setEditing={setEditing} />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The side of the viewer with the photo's details, and what this person can do with it. */
function PhotoPanel({ photo, photos, before, after, ownerName, isOwner, editing, setEditing }: {
  photo: ProfilePhoto; photos: ProfilePhoto[];
  /** Its neighbours in the collection that is open: "Earlier" and "Later" trade places with these. */
  before?: string; after?: string;
  ownerName: string; isOwner: boolean; editing: boolean; setEditing: (on: boolean) => void;
}) {
  const { t } = useT('mod_profile_photos');
  const { viewer } = useViewer();
  const afterWrite = useAfterWrite();
  const now = (): PhotoDetails => ({ description: photo.description, collection: photo.collection, visibleTo: photo.visibleTo ?? 'everyone' });
  const [details, setDetails] = useState<PhotoDetails>(now);
  const [asking, setAsking] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const reported = useRef(false);
  const canRemove = isOwner || isSuperAdmin(viewer);

  async function run(write: () => Promise<WriteResult<unknown>>, then?: () => void) {
    setBusy(true); setErrors([]);
    let r: WriteResult<unknown>;
    try { r = await write(); } catch { r = { ok: false, errors: [] }; }
    setBusy(false);
    if (!r.ok) return setErrors(r.errors.length ? r.errors : [t('common:error')]);
    then?.();
    await afterWrite();
  }
  const tradeWith = (other: string) => void run(() => setPhotoOrder(viewer, photos.map((p) => (p.id === other ? photo.id : p.id === photo.id ? other : p.id))));

  return (
    <aside aria-label={t('viewer.details')} className="flex max-h-[45dvh] min-w-0 flex-col gap-4 overflow-y-auto border-t border-line bg-surface p-4 sm:max-h-none sm:border-s sm:border-t-0 sm:p-5 [@media(vertical-viewport-segments:2)]:max-h-none">
      {editing ? (
        <form className="flex flex-col gap-4" noValidate onSubmit={(e) => { e.preventDefault(); void run(() => changePhoto(viewer, photo.id, details), () => setEditing(false)); }}>
          <h2 className="font-display text-2xl">{t('viewer.editTitle')}</h2>
          <PhotoFields value={details} onChange={setDetails} />
          <Errors errors={errors} />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy}>{busy ? t('common:saving') : t('common:save')}</Button>
            <Button type="button" variant="ghost" onClick={() => { setDetails(now()); setErrors([]); setEditing(false); }}>{t('common:cancel')}</Button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <p className="text-sm text-muted">{t('viewer.by', { name: ownerName })}</p>
            {photo.description
              ? <p className="break-words text-base">{photo.description}</p>
              : isOwner && <p className="text-sm text-muted">{t('viewer.noDescription')}</p>}
          </div>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted">{t('fields.collection')}</dt><dd>{t(`collections.${photo.collection}`)}</dd>
            {photo.visibleTo && <><dt className="text-muted">{t('fields.who')}</dt><dd>{t(`who.${photo.visibleTo}`)}</dd></>}
            <dt className="text-muted">{t('viewer.added')}</dt><dd>{fmtDate(photo.createdAt)}</dd>
          </dl>
          {photo.hidden && <p className="rounded-lg border border-line bg-surface-2 p-3 text-sm">{t(isOwner ? 'viewer.hiddenOwn' : 'viewer.hiddenTeam')}</p>}
          <Errors errors={errors} />
          {asking ? (
            <div role="group" aria-label={t('remove.title')} className="flex flex-col gap-3 rounded-lg border border-danger/60 p-3">
              <p className="font-medium">{t('remove.title')}</p>
              <p className="text-sm text-text/85">{t('remove.help')}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" autoFocus className={small} onClick={() => setAsking(false)}>{t('remove.keep')}</button>
                <button type="button" disabled={busy} className={clsx(small, '!border-danger text-danger')} onClick={() => void run(() => removePhoto(viewer, photo.id))}>{busy ? t('remove.removing') : t('remove.confirm')}</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {isOwner && <button type="button" className={small} onClick={() => { setErrors([]); setEditing(true); }}><Icon name="pen" className="size-4" />{t('common:edit')}</button>}
              {isOwner && (before || after) && (
                <>
                  <button type="button" className={small} disabled={busy || !before} onClick={() => before && tradeWith(before)}>{t('viewer.earlier')}</button>
                  <button type="button" className={small} disabled={busy || !after} onClick={() => after && tradeWith(after)}>{t('viewer.later')}</button>
                </>
              )}
              {canRemove && <button type="button" className={clsx(small, 'text-danger')} onClick={() => { setErrors([]); setAsking(true); }}><Icon name="trash" className="size-4" />{t('common:remove')}</button>}
              {!isOwner && viewer.member && <button type="button" className={small} onClick={() => setReporting(true)}><Icon name="moderation" className="size-4" />{t('report.button')}</button>}
            </div>
          )}
        </>
      )}
      {reporting && (
        <ReportDialog authorName={ownerName} custom={{
          title: t('report.title'), description: t('report.description', { name: ownerName }), thanks: t('report.thanks'),
          send: async (reason, note) => { const r = await reportPhoto(viewer, photo.id, reason, note); reported.current = r.ok; return r; },
        }} onClose={() => {
          setReporting(false);
          // The photo leaves this person's view once they have read what happens next, not while they read it.
          if (reported.current) void afterWrite();
        }} />
      )}
    </aside>
  );
}
