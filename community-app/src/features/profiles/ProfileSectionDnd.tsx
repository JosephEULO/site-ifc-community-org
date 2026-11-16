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
import { sectionLabel, type ProfileColumn, type ProfileLayout, type ProfileSectionId } from '@/core/profile/layout';
import { GripIcon } from '../cardLayout/CardArranger';

const COLUMN_NAME: Record<ProfileColumn, string> = { side: 'side column', main: 'main column' };
const columnOf = (layout: ProfileLayout, id: string): ProfileColumn | undefined => (layout.side.includes(id as ProfileSectionId) ? 'side' : layout.main.includes(id as ProfileSectionId) ? 'main' : undefined);
const asLayout = (cols: Record<string, string[]>): ProfileLayout => ({ side: (cols.side ?? []) as ProfileSectionId[], main: (cols.main ?? []) as ProfileSectionId[] });
const move = (layout: ProfileLayout, id: string, to: ProfileColumn, index: number) => asLayout(moveCard({ side: layout.side, main: layout.main }, id, to, index));

/** Wraps the two columns while arranging; `layout` is the draft and `onChange` replaces it. */
export function ProfileSectionDnd({ layout, onChange, children }: { layout: ProfileLayout; onChange: (next: ProfileLayout) => void; children: React.ReactNode }) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [moving, setMoving] = useState<ProfileLayout | null>(null); // the order while a section is held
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

  const containerOf = (l: ProfileLayout, id: string): ProfileColumn | undefined => (id === 'side' || id === 'main' ? id : columnOf(l, id));
  const placeOf = (id: string) => { const c = columnOf(ref.current, id); return c ? `${ref.current[c].indexOf(id as ProfileSectionId) + 1} of ${ref.current[c].length} in the ${COLUMN_NAME[c]}` : ''; };
  const nameOf = (id: string | number) => (id === 'side' || id === 'main' ? COLUMN_NAME[id] : sectionLabel(id as ProfileSectionId));
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}. Use the arrow keys to move it, Space to drop it, Escape to cancel.`,
    onDragOver: ({ active, over }) => (over ? `${nameOf(active.id)} is now ${placeOf(String(active.id))}.` : undefined),
    onDragEnd: ({ active }) => `Dropped ${nameOf(active.id)}, ${placeOf(String(active.id))}. Save the layout to keep it.`,
    onDragCancel: ({ active }) => `Moving ${nameOf(active.id)} was cancelled.`,
  };

  const onDragStart = (e: DragStartEvent) => { lastOverId.current = null; setActiveId(String(e.active.id)); setMoving(layout); };
  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || !moving) return;
    const from = containerOf(moving, String(active.id));
    const to = containerOf(moving, String(over.id));
    if (!from || !to || from === to || justMoved.current) return;
    const at = over.id === to ? moving[to].length : moving[to].indexOf(String(over.id) as ProfileSectionId);
    justMoved.current = true;
    setMoving(move(moving, String(active.id), to, at < 0 ? moving[to].length : at));
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const l = moving ?? layout;
    setActiveId(null);
    setMoving(null);
    if (!over) return;
    const to = containerOf(l, String(over.id)) ?? columnOf(l, String(active.id))!;
    const at = over.id === to ? l[to].length : l[to].indexOf(String(over.id) as ProfileSectionId);
    onChange(move(l, String(active.id), to, at < 0 ? l[to].length : at));
  };

  return (
    <DndContext sensors={sensors} collisionDetection={collisionDetection} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd}
      onDragCancel={() => { setActiveId(null); setMoving(null); }}
      accessibility={{ announcements, screenReaderInstructions: { draggable: 'To move this section, press Space, then the arrow keys, then Space again to drop it.' } }}>
      <MovingLayout.Provider value={current}>{children}</MovingLayout.Provider>
      <DragOverlay>{activeId ? <div className="rounded-xl border-2 border-tungsten bg-surface px-4 py-3 text-sm font-medium shadow-xl">{nameOf(activeId)}</div> : null}</DragOverlay>
    </DndContext>
  );
}

const MovingLayout = createContext<ProfileLayout | null>(null);
/** The order to draw while arranging: the held order during a drag, otherwise the draft. */
export const useArrangeLayout = (fallback: ProfileLayout) => useContext(MovingLayout) ?? fallback;

/** One column's drop area while arranging. */
export function SortableColumn({ id, ids, children }: { id: ProfileColumn; ids: string[]; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <SortableContext id={id} items={ids} strategy={verticalListSortingStrategy}>
      <div ref={setNodeRef} role="list" aria-label={`Sections in the ${COLUMN_NAME[id]}`} className={clsx('flex min-h-24 flex-col gap-5 rounded-xl', isOver && 'outline outline-2 outline-dashed outline-tungsten/60')}>
        {children}
        {ids.length === 0 && <p className="grid min-h-24 place-items-center rounded-[var(--radius-card)] border border-dashed border-line text-sm text-muted">Drop a section here</p>}
      </div>
    </SortableContext>
  );
}

/** One section while arranging: its drag handle, Up, Down and the other-column button, then the section (inert). */
export function SortableSection({ id, place, onUp, onDown, across, children }: {
  id: ProfileSectionId; place: string; onUp?: () => void; onDown?: () => void; across: { label: string; go: () => void }; children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const name = sectionLabel(id);
  const small = 'rounded-md px-2 py-1 text-xs text-text/90 hover:bg-surface-2 disabled:opacity-40';
  return (
    <div ref={setNodeRef} role="listitem" style={{ transform: CSS.Transform.toString(transform), transition }}
      className={clsx('rounded-[var(--radius-card)] border border-dashed border-tungsten/60 p-2', isDragging && 'opacity-40')}>
      <div role="group" aria-label={`Move ${name}`} className="mb-2 flex flex-wrap items-center gap-1 text-xs">
        <button ref={setActivatorNodeRef} type="button" {...attributes} {...listeners} aria-label={`Drag ${name}, ${place}`}
          className="cursor-grab touch-none rounded-md p-1.5 text-tungsten hover:bg-surface-2 active:cursor-grabbing">
          <GripIcon className="size-4" />
        </button>
        <span className="label-caps mr-auto px-1 text-tungsten">{name}</span>
        <button type="button" className={small} disabled={!onUp} onClick={onUp}>Up<span className="sr-only">: {name}</span></button>
        <button type="button" className={small} disabled={!onDown} onClick={onDown}>Down<span className="sr-only">: {name}</span></button>
        <button type="button" className={small} onClick={across.go}>{across.label}<span className="sr-only">: {name}</span></button>
      </div>
      {/* Inert while arranging, so a press moves the section instead of opening a link in it. */}
      <div className="pointer-events-none select-none opacity-90" inert>{children}</div>
    </div>
  );
}
