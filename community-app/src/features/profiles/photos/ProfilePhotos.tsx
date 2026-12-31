/**
 * The Photos section of a member's profile (kit feature profile_photos, off to start; PHOTOS-001). `preview` is the short one on
 * the Studio profile's Overview: the first photo large, a few more, and "See all". `all` is every photo, by collection, which
 * is also where the member puts them in order.
 */
import clsx from 'clsx';
import { useId, useState } from 'react';
import { useT } from '@/core/i18n';
import { PHOTO_COLLECTIONS, profilePhotosOn, type ProfilePhoto } from '@/core/profilePhotos';
import type { Member } from '@/core/types';
import { Icon } from '@/design-system';
import { AddPhotoDialog } from './AddPhotoDialog';
import { ArrangePhotos } from './ArrangePhotos';
import { PhotoPicture } from './PhotoPicture';
import { PhotoViewer, type PhotoFilter } from './PhotoViewer';
import { usePhotoName, useProfilePhotos } from './useProfilePhotos';

const action = 'inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-tungsten hover:underline sm:min-h-9';

export function ProfilePhotos({ member, isOwner, view, onSeeAll, className }: {
  member: Pick<Member, 'id' | 'displayName'>; isOwner: boolean; view: 'preview' | 'all'; onSeeAll?: () => void; className?: string;
}) {
  const { t } = useT('mod_profile_photos');
  const { photos, limit } = useProfilePhotos(member.id);
  const headingId = useId();
  const [filter, setFilter] = useState<PhotoFilter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [arranging, setArranging] = useState(false);
  if (!profilePhotosOn() || (!photos.length && !isOwner)) return null;

  const all = view === 'all';
  const full = photos.length >= limit;
  const inFilter = photos.filter((p) => filter === 'all' || p.collection === filter);
  const active: PhotoFilter = inFilter.length ? filter : 'all';
  // On the Overview the member's "Add a photo" takes the fifth place.
  const shown = all ? (inFilter.length ? inFilter : photos) : photos.slice(0, isOwner ? 4 : 5);
  const collections = PHOTO_COLLECTIONS.filter((c) => photos.some((p) => p.collection === c));

  return (
    <section aria-labelledby={headingId} data-profile-photos={view} className={clsx('studio-card flex flex-col gap-4 rounded-xl border border-line bg-surface p-4 sm:p-5', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 border-b border-line pb-3">
        <h2 id={headingId} className="font-display text-[1.6rem] leading-tight">{t('section.title')}{photos.length > 0 && <span className="ms-2 align-middle font-sans text-sm text-muted">{photos.length}</span>}</h2>
        <div className="flex items-center gap-4">
          {all && isOwner && photos.length > 1 && !arranging && <button type="button" className={action} onClick={() => setArranging(true)}>{t('section.arrange')}</button>}
          {!all && photos.length > 0 && onSeeAll && <button type="button" className={action} onClick={onSeeAll}>{t('common:seeAll')}<span className="sr-only"> {t('section.title')}</span></button>}
        </div>
      </div>

      {arranging && all ? <ArrangePhotos photos={photos} onDone={() => setArranging(false)} /> : (
        <>
          {!photos.length && <p className="text-sm text-text/85">{t('section.empty')}</p>}
          {all && collections.length > 1 && (
            <div role="group" aria-label={t('section.show')} className="-mx-1 flex gap-2 overflow-x-auto px-1 py-0.5">
              {(['all', ...collections] as PhotoFilter[]).map((c) => (
                <button key={c} type="button" aria-pressed={active === c} onClick={() => setFilter(c)}
                  className={clsx('min-h-11 shrink-0 rounded-full border px-4 text-sm sm:min-h-9', active === c ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line hover:border-tungsten')}>
                  {c === 'all' ? t('section.all') : t(`collections.${c}`)} <span className="text-muted">{c === 'all' ? photos.length : photos.filter((p) => p.collection === c).length}</span>
                </button>
              ))}
            </div>
          )}
          <ul className={clsx('grid grid-cols-2 gap-2', all ? 'sm:grid-cols-3 lg:grid-cols-4' : 'sm:grid-cols-4')}>
            {shown.map((p, i) => <PhotoTile key={p.id} photo={p} n={i + 1} large={!all && i === 0} onOpen={() => setOpenId(p.id)} />)}
            {isOwner && !full && (
              <li>
                <button type="button" onClick={() => setAdding(true)} className="flex aspect-[4/3] h-full w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-tungsten/60 p-2 text-center text-sm font-medium text-tungsten hover:bg-tungsten/10">
                  <Icon name="plus" className="size-5" />{t('section.add')}
                </button>
              </li>
            )}
          </ul>
          {isOwner && full && <p className="text-sm text-muted">{t('errors.full', { max: limit })}</p>}
        </>
      )}

      {adding && <AddPhotoDialog onClose={() => setAdding(false)} />}
      {openId && <PhotoViewer photos={photos} startId={openId} filter={all ? active : 'all'} ownerName={member.displayName} isOwner={isOwner} onClose={() => setOpenId(null)} />}
    </section>
  );
}

function PhotoTile({ photo, n, large, onOpen }: { photo: ProfilePhoto; n: number; large: boolean; onOpen: () => void }) {
  const { t } = useT('mod_profile_photos');
  const nameOf = usePhotoName();
  // Said on the tile only where fewer people see it than expected; "Everyone" needs no label.
  const note = photo.hidden ? 'hidden' : photo.visibleTo === 'me' || photo.visibleTo === 'members' ? photo.visibleTo : null;
  return (
    <li className={clsx(large && 'col-span-2 sm:row-span-2')}>
      <button type="button" onClick={onOpen} aria-label={`${t('section.open', { photo: nameOf(photo, n) })}${note ? `. ${t(`tile.${note}`)}` : ''}`}
        className={clsx('group relative block h-full w-full overflow-hidden rounded-lg bg-surface-2', large ? 'aspect-[16/10] sm:aspect-[4/3]' : 'aspect-[4/3]')}>
        <PhotoPicture photo={photo} alt="" className="absolute inset-0 size-full object-cover transition duration-300 group-hover:scale-[1.03] motion-reduce:transition-none" />
        {note && <span aria-hidden className="absolute start-1.5 top-1.5 inline-flex max-w-[calc(100%-0.75rem)] items-center gap-1 truncate rounded-full bg-black/75 px-2 py-0.5 text-xs text-white"><Icon name="lock" className="size-3 shrink-0" />{t(`tile.${note}`)}</span>}
        {large && photo.description && <span aria-hidden className="absolute inset-x-0 bottom-0 line-clamp-2 bg-gradient-to-t from-black/85 to-transparent px-3 pb-2.5 pt-8 text-start text-sm text-white">{photo.description}</span>}
      </button>
    </li>
  );
}
