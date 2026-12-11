/**
 * Dragging profile sections (Joey, Nov 16: "Yes, draggable"). While a profile is being arranged, each section has a
 * drag handle: mouse, touch, or the keyboard (Space to pick up, arrows to move, Space to drop, Escape to cancel). The
 * Up, Down and other-column buttons stay beside it, since dragging is fiddly on a phone. Nothing is saved until
 * "Save layout"; the profile's own toolbar does that, so a moderator's change still goes in the Audit log.
 */
import {
  closestCenter, DndContext, DragOverlay, getFirstCollision, KeyboardSensor, PointerSensor, pointerWithin, rectIntersection, useDroppable, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import clsx from 'clsx';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { moveCard } from '@/core/cardLayout';
import { useT } from '@/core/i18n';
import type { ProfileColumn } from '@/core/profile/layout';

/** Two columns of ids: the profile's sections (classic) or its Overview cards (Studio). */
export interface TwoColumns<I extends string = string> { side: I[]; main: I[] }
import { GripIcon } from '../cardLayout/CardArranger';

/** "side column" / "main column", in the viewer's language (profiles:ProfileSectionDnd.columns). */
const useColumnName = () => {
  const { t } = useT('profiles');
  return (c: ProfileColumn) => t(`ProfileSectionDnd.columns.${c}`);
};
const columnOf = (layout: TwoColumns, id: string): ProfileColumn | undefined => (layout.side.includes(id) ? 'side' : layout.main.includes(id) ? 'main' : undefined);
const move = <L extends TwoColumns>(layout: L, id: string, to: ProfileColumn, index: number): L => {
  const cols = moveCard({ side: layout.side, main: layout.main }, id, to, index);
  return { ...layout, side: cols.side ?? [], main: cols.main ?? [] };
};

/** Wraps the two columns while arranging; `layout` is the draft and `onChange` replaces it. */
export function ProfileSectionDnd<L extends TwoColumns>({ layout, onChange, labelOf, children }: { layout: L; onChange: (next: L) => void; labelOf: (id: string) => string; children: React.ReactNode }) {
  const { t } = useT('profiles');
  const columnName = useColumnName();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [moving, setMoving] = useState<L | null>(null); // the order while a section is held
  const current = moving ?? layout;
  // As in the Home card arranger: hold the drop target steady for a frame after a column change, so the columns don't
  // trade places under the pointer forever.
  const ref = useRef(current);
  ref.current = current;
  const lastOverId = useRef<string | null>(null);
  const justMoved = useRef(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => { justMoved.current = false; });
    return () => cancelAnimationFrame(frame);
  }, [moving]);
  const collisionDetection: CollisionDetection = useCallback((args) => {
    const underPointer = pointerWithin(args);
    let overId = getFirstCollision(underPointer.length ? underPointer : rectIntersection(args), 'id');
    if (overId != null) {
      const inColumn = (ref.current as unknown as Record<string, string[]>)[String(overId)];
      if (inColumn?.length) overId = closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => c.id !== overId && inColumn.includes(String(c.id))) })[0]?.id ?? overId;
      lastOverId.current = String(overId);
      return [{ id: overId }];
    }
    if (justMoved.current && activeId) lastOverId.current = activeId;
    return lastOverId.current ? [{ id: lastOverId.current }] : [];
  }, [activeId]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const containerOf = (l: TwoColumns, id: string): ProfileColumn | undefined => (id === 'side' || id === 'main' ? id : columnOf(l, id));
  const placeOf = (id: string) => {
    const c = columnOf(ref.current, id);
    return c ? t('ProfileSectionDnd.placeIn', { n: ref.current[c].indexOf(id) + 1, total: ref.current[c].length, column: columnName(c) }) : '';
  };
  const nameOf = (id: string | number) => (id === 'side' || id === 'main' ? columnName(id) : labelOf(String(id)));
  const announcements: Announcements = {
    onDragStart: ({ active }) => t('ProfileSectionDnd.pickedUp', { name: nameOf(active.id) }),
    onDragOver: ({ active, over }) => (over ? t('ProfileSectionDnd.isNow', { name: nameOf(active.id), place: placeOf(String(active.id)) }) : undefined),
    onDragEnd: ({ active }) => t('ProfileSectionDnd.dropped', { name: nameOf(active.id), place: placeOf(String(active.id)) }),
    onDragCancel: ({ active }) => t('ProfileSectionDnd.cancelled', { name: nameOf(active.id) }),
  };

  const onDragStart = (e: DragStartEvent) => { lastOverId.current = null; setActiveId(String(e.active.id)); setMoving(layout); };
  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || !moving) return;
    const from = containerOf(moving, String(active.id));
    const to = containerOf(moving, String(over.id));
    if (!from || !to || from === to || justMoved.current) return;
    const at = over.id === to ? moving[to].length : moving[to].indexOf(String(over.id));
    justMoved.current = true;
    setMoving(move(moving, String(active.id), to, at < 0 ? moving[to].length : at));
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const l = moving ?? layout;
    setActiveId(null);
    setMoving(null);
    if (!over) return;
    const to = containerOf(l, String(over.id)) ?? columnOf(l, String(active.id))!;
    const at = over.id === to ? l[to].length : l[to].indexOf(String(over.id));
    onChange(move(l, String(active.id), to, at < 0 ? l[to].length : at));
  };

  return (
    <DndContext sensors={sensors} collisionDetection={collisionDetection} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd}
      onDragCancel={() => { setActiveId(null); setMoving(null); }}
      accessibility={{ announcements, screenReaderInstructions: { draggable: t('ProfileSectionDnd.instructions') } }}>
      <MovingLayout.Provider value={current}>{children}</MovingLayout.Provider>
      <DragOverlay>{activeId ? <div className="rounded-xl border-2 border-tungsten bg-surface px-4 py-3 text-sm font-medium shadow-xl">{nameOf(activeId)}</div> : null}</DragOverlay>
    </DndContext>
  );
}

const MovingLayout = createContext<TwoColumns | null>(null);
/** The order to draw while arranging: the held order during a drag, otherwise the draft. */
export const useArrangeLayout = <L extends TwoColumns>(fallback: L): L => (useContext(MovingLayout) as L | null) ?? fallback;

/** One column's drop area while arranging: the profile's sections, or (Studio) its Overview cards. */
export function SortableColumn({ id, ids, kind = 'sections', children }: { id: ProfileColumn; ids: string[]; kind?: 'sections' | 'cards'; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  const { t } = useT('profiles');
  const columnName = useColumnName();
  return (
    <SortableContext id={id} items={ids} strategy={verticalListSortingStrategy}>
      <div ref={setNodeRef} role="list" aria-label={t(kind === 'cards' ? 'ProfileSectionDnd.cardsIn' : 'ProfileSectionDnd.sectionsIn', { column: columnName(id) })} className={clsx('flex min-h-24 flex-col gap-5 rounded-xl', isOver && 'outline outline-2 outline-dashed outline-tungsten/60')}>
        {children}
        {ids.length === 0 && <p className="grid min-h-24 place-items-center rounded-[var(--radius-card)] border border-dashed border-line text-sm text-muted">{t('ProfileSectionDnd.dropHere')}</p>}
      </div>
    </SortableContext>
  );
}

/** One section while arranging: its drag handle, Up, Down and the other-column button, then the section (inert). */
export function SortableSection({ id, name, place, onUp, onDown, across, children }: {
  id: string; name: string; place: string; onUp?: () => void; onDown?: () => void; across: { label: string; go: () => void }; children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const { t } = useT('profiles');
  const small = 'rounded-md px-2 py-1 text-xs text-text/90 hover:bg-surface-2 disabled:opacity-40';
  return (
    <div ref={setNodeRef} role="listitem" style={{ transform: CSS.Transform.toString(transform), transition }}
      className={clsx('rounded-[var(--radius-card)] border border-dashed border-tungsten/60 p-2', isDragging && 'opacity-40')}>
      <div role="group" aria-label={t('ProfileSections.moveLabel', { name })} className="mb-2 flex flex-wrap items-center gap-1 text-xs">
        <button ref={setActivatorNodeRef} type="button" {...attributes} {...listeners} aria-label={t('ProfileSectionDnd.drag', { name, place })}
          className="cursor-grab touch-none rounded-md p-1.5 text-tungsten hover:bg-surface-2 active:cursor-grabbing">
          <GripIcon className="size-4" />
        </button>
        <span className="label-caps me-auto min-w-0 break-words px-1 text-tungsten">{name}</span>
        <button type="button" className={small} disabled={!onUp} onClick={onUp}>{t('ProfileSections.up')}<span className="sr-only">: {name}</span></button>
        <button type="button" className={small} disabled={!onDown} onClick={onDown}>{t('ProfileSections.down')}<span className="sr-only">: {name}</span></button>
        <button type="button" className={small} onClick={across.go}>{across.label}<span className="sr-only">: {name}</span></button>
      </div>
      {/* Inert while arranging, so a press moves the section instead of opening a link in it. */}
      <div className="pointer-events-none select-none opacity-90" inert>{children}</div>
    </div>
  );
}
