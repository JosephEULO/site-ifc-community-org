/**
 * Putting your photos in order: drag a photo (mouse, touch, or the keyboard: Space, arrows, Space), or use its Earlier and
 * Later buttons, since dragging is fiddly on a phone. Nothing is saved until "Save order".
 */
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import clsx from 'clsx';
import { useState } from 'react';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';
import { setPhotoOrder, type ProfilePhoto } from '@/core/profilePhotos';
import { useAfterWrite } from '@/core/useAfterWrite';
import { Button } from '@/design-system';
import { Errors } from '@/features/admin/AdminDialog';
import { GripIcon } from '@/features/cardLayout/CardArranger';
import { PhotoPicture } from './PhotoPicture';
import { usePhotoName } from './useProfilePhotos';

export function ArrangePhotos({ photos, onDone }: { photos: ProfilePhoto[]; onDone: () => void }) {
  const { t } = useT('mod_profile_photos');
  const { viewer } = useViewer();
  const afterWrite = useAfterWrite();
  const nameOf = usePhotoName();
  const [order, setOrder] = useState(() => photos.map((p) => p.id));
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [moved, setMoved] = useState('');
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const names = new Map(photos.map((p, i) => [p.id, nameOf(p, i + 1)]));
  const say = (id: string, i: number) => t('arrange.isNow', { photo: names.get(id), n: i + 1, total: order.length });
  const move = (id: string, to: number) => { setOrder((o) => arrayMove(o, o.indexOf(id), to)); setMoved(say(id, to)); };

  const announcements: Announcements = {
    onDragStart: ({ active }) => t('arrange.pickedUp', { photo: names.get(String(active.id)) }),
    onDragOver: ({ active, over }) => (over ? say(String(active.id), order.indexOf(String(over.id))) : undefined),
    onDragEnd: ({ active, over }) => say(String(active.id), order.indexOf(String(over?.id ?? active.id))),
    onDragCancel: ({ active }) => t('arrange.cancelled', { photo: names.get(String(active.id)) }),
  };
  async function save() {
    setBusy(true); setErrors([]);
    const r = await setPhotoOrder(viewer, order).catch(() => ({ ok: false as const, errors: [] as string[] }));
    setBusy(false);
    if (!r.ok) return setErrors(r.errors.length ? r.errors : [t('common:error')]);
    await afterWrite();
    onDone();
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text/85">{t('arrange.help')}</p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} accessibility={{ announcements, screenReaderInstructions: { draggable: t('arrange.instructions') } }}
        onDragEnd={({ active, over }: DragEndEvent) => { if (over && over.id !== active.id) setOrder((o) => arrayMove(o, o.indexOf(String(active.id)), o.indexOf(String(over.id)))); }}>
        <SortableContext items={order} strategy={rectSortingStrategy}>
          <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {order.map((id, i) => {
              const photo = photos.find((p) => p.id === id);
              return photo ? <SortablePhoto key={id} photo={photo} name={names.get(id)!} first={i === 0} last={i === order.length - 1} onMove={(n) => move(id, i + n)} /> : null;
            })}
          </ol>
        </SortableContext>
      </DndContext>
      <p role="status" className="sr-only">{moved}</p>
      <Errors errors={errors} />
      <div className="flex flex-wrap gap-3">
        <Button type="button" disabled={busy} onClick={() => void save()}>{busy ? t('common:saving') : t('arrange.save')}</Button>
        <Button type="button" variant="ghost" onClick={onDone}>{t('common:cancel')}</Button>
      </div>
    </div>
  );
}

function SortablePhoto({ photo, name, first, last, onMove }: { photo: ProfilePhoto; name: string; first: boolean; last: boolean; onMove: (n: 1 | -1) => void }) {
  const { t } = useT('mod_profile_photos');
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: photo.id });
  const step = 'min-h-11 flex-1 px-1 text-xs font-medium hover:bg-surface-2 disabled:opacity-40';
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={clsx('overflow-hidden rounded-lg border border-line bg-surface', isDragging && 'relative z-10 opacity-70')}>
      <button type="button" {...attributes} {...listeners} aria-label={t('arrange.handle', { photo: name })} className="relative block aspect-[4/3] w-full cursor-grab touch-none active:cursor-grabbing">
        <PhotoPicture photo={photo} alt="" className="absolute inset-0 size-full object-cover" />
        <span aria-hidden className="absolute end-1.5 top-1.5 rounded-md bg-black/70 p-1 text-white"><GripIcon className="size-4" /></span>
      </button>
      <div className="flex divide-x divide-line border-t border-line">
        <button type="button" className={step} disabled={first} onClick={() => onMove(-1)} aria-label={t('arrange.earlier', { photo: name })}>{t('viewer.earlier')}</button>
        <button type="button" className={step} disabled={last} onClick={() => onMove(1)} aria-label={t('arrange.later', { photo: name })}>{t('viewer.later')}</button>
      </div>
    </li>
  );
}
