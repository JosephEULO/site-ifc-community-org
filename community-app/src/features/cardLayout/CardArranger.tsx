/**
 * Drag-and-drop cards (Joey, 2026-11-15). A member presses "Arrange cards", drags a card by its handle (mouse, touch,
 * or the keyboard: Space to pick up, arrows to move, Space to drop) or uses its Move buttons, and the order is saved to
 * their account. "Reset layout" goes back to the page's default order. Visitors see the default order.
 */
import {
  closestCenter, DndContext, DragOverlay, getFirstCollision, KeyboardSensor, PointerSensor, pointerWithin, rectIntersection, useDroppable, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { arrangeCards, CARD_PAGES, columnOf, getCardLayout, moveCard, saveCardLayout, type CardColumns, type CardPageId } from '@/core/cardLayout';
import { useViewer } from '@/core/auth/useViewer';
import { useT } from '@/core/i18n';

export interface ArrangeableCard { label: string; node: React.ReactNode }

interface Props<C extends string> {
  page: CardPageId;
  cards: Record<string, ArrangeableCard>;
  columnLabels: Record<C, string>;
  /** Lays out the page: each column's cards, and the Arrange button or toolbar. */
  children: (parts: { columns: Record<C, React.ReactNode>; toolbar: React.ReactNode }) => React.ReactNode;
}

export function CardArranger<C extends string>({ page, cards, columnLabels, children }: Props<C>) {
  const { viewer, account } = useViewer();
  const { t } = useT('cardLayout');
  const qc = useQueryClient();
  const defaults = CARD_PAGES[page] as CardColumns;
  const key = ['card-layout', page, account.id];
  const { data: saved } = useQuery({ queryKey: key, queryFn: () => getCardLayout(viewer, page), enabled: !!viewer.member });
  const [arranging, setArranging] = useState(false);
  const [draft, setDraft] = useState<CardColumns | null>(null); // the order while a card is being dragged
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const layout = draft ?? arrangeCards(defaults, saved);
  const columnNames = Object.keys(defaults) as C[];

  // Moving a card into another column moves the columns under the pointer, which can make the drop target flip back
  // and forth forever (the page crashed with "Maximum update depth" on Home, 2026-11-15). As in dnd-kit's own
  // multiple-columns recipe: hold the target steady for one frame after a column change, and pick the target from what
  // is under the pointer, then the closest card within that column.
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const lastOverId = useRef<string | null>(null);
  const justMoved = useRef(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => { justMoved.current = false; });
    return () => cancelAnimationFrame(frame);
  }, [draft]);
  const collisionDetection: CollisionDetection = useCallback((args) => {
    const underPointer = pointerWithin(args);
    const hits = underPointer.length ? underPointer : rectIntersection(args);
    let overId = getFirstCollision(hits, 'id');
    if (overId != null) {
      const current = layoutRef.current;
      const inColumn = current[String(overId)];
      if (inColumn?.length) {
        const closest = closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => c.id !== overId && inColumn.includes(String(c.id))) });
        overId = closest[0]?.id ?? overId;
      }
      lastOverId.current = String(overId);
      return [{ id: overId }];
    }
    if (justMoved.current && activeId) lastOverId.current = activeId;
    return lastOverId.current ? [{ id: lastOverId.current }] : [];
  }, [activeId]);

  const persist = async (next: CardColumns | null) => {
    qc.setQueryData(key, next);
    const r = await saveCardLayout(viewer, page, next);
    setError(r.ok ? null : r.errors[0] ?? t('CardArranger.saveFailed'));
    if (!r.ok) void qc.invalidateQueries({ queryKey: key });
  };
  const move = (id: string, toColumn: string, toIndex: number) => void persist(moveCard(layout, id, toColumn, toIndex));

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const labelOf = (id: string | number) => cards[String(id)]?.label ?? t('CardArranger.card');
  const colLabelOf = (id: string) => columnLabels[(columnOf(layout, id) ?? id) as C] ?? '';
  const placeOf = (id: string) => { const c = columnOf(layout, id); return c ? t('CardArranger.placeIn', { n: layout[c]!.indexOf(id) + 1, total: layout[c]!.length, column: columnLabels[c as C] }) : ''; };
  const announcements: Announcements = {
    onDragStart: ({ active }) => t('CardArranger.pickedUp', { card: labelOf(active.id) }),
    onDragOver: ({ active, over }) => (over ? t('CardArranger.isNow', { card: labelOf(active.id), place: placeOf(String(active.id)) }) : undefined),
    onDragEnd: ({ active }) => t('CardArranger.dropped', { card: labelOf(active.id), place: placeOf(String(active.id)) }),
    onDragCancel: ({ active }) => t('CardArranger.cancelled', { card: labelOf(active.id) }),
  };
  const containerOf = (id: string) => (id in layout ? id : columnOf(layout, id));

  const onDragStart = (e: DragStartEvent) => { lastOverId.current = null; setActiveId(String(e.active.id)); setDraft(layout); };
  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || !draft) return;
    const from = containerOf(String(active.id));
    const to = containerOf(String(over.id));
    if (!from || !to || from === to || justMoved.current) return;
    const overIndex = String(over.id) in draft ? draft[to]!.length : draft[to]!.indexOf(String(over.id));
    justMoved.current = true;
    setDraft(moveCard(draft, String(active.id), to, overIndex < 0 ? draft[to]!.length : overIndex));
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const current = draft ?? layout;
    setActiveId(null);
    setDraft(null);
    if (!over) return;
    const to = (String(over.id) in current ? String(over.id) : columnOf(current, String(over.id))) ?? columnOf(current, String(active.id))!;
    const index = String(over.id) in current ? current[to]!.length : current[to]!.indexOf(String(over.id));
    void persist(moveCard(current, String(active.id), to, index < 0 ? current[to]!.length : index));
  };

  const columns = Object.fromEntries(columnNames.map((col) => [col, arranging ? (
    <Column key={col} id={col} label={columnLabels[col]} ids={layout[col]!}>
      {layout[col]!.map((id, i) => (
        <SortableCard
          key={id}
          id={id}
          label={labelOf(id)}
          place={t('CardArranger.place', { n: i + 1, total: layout[col]!.length })}
          onUp={i > 0 ? () => move(id, col, i - 1) : undefined}
          onDown={i < layout[col]!.length - 1 ? () => move(id, col, i + 1) : undefined}
          otherColumns={columnNames.filter((c) => c !== col).map((c) => ({ label: columnLabels[c], go: () => move(id, c, layout[c]!.length) }))}
        >{cards[id]?.node}</SortableCard>
      ))}
    </Column>
  ) : layout[col]!.map((id) => <div key={id} className="contents">{cards[id]?.node}</div>)])) as Record<C, React.ReactNode>;

  const toolbar = !viewer.member ? null : arranging ? (
    <div role="region" aria-label={t('CardArranger.arrange')} className="flex w-full flex-wrap items-center gap-2 rounded-xl border border-tungsten/50 bg-surface px-4 py-3 text-sm">
      <span className="me-auto min-w-0 break-words text-text/90">{t('CardArranger.help')}</span>
      {error && <span role="alert" className="w-full text-danger">{error}</span>}
      <button type="button" className="rounded-md border border-line px-3 py-1.5 hover:border-tungsten" onClick={() => void persist(null)}>{t('CardArranger.reset')}</button>
      <button type="button" className="rounded-md bg-tungsten px-3 py-1.5 font-semibold text-ink" onClick={() => setArranging(false)}>{t('common:done')}</button>
    </div>
  ) : (
    // A small pill like the Admin button beside it (Joey, 2026-11-15).
    <button type="button" className="label-caps inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-text transition hover:border-tungsten motion-reduce:transition-none" onClick={() => setArranging(true)}>
      <GripIcon className="size-4 text-tungsten" />{t('CardArranger.arrange')}
    </button>
  );

  const page_ = children({ columns, toolbar });
  if (!arranging) return <>{page_}</>;
  return (
    <DndContext sensors={sensors} collisionDetection={collisionDetection} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd}
      onDragCancel={() => { setActiveId(null); setDraft(null); }} accessibility={{ announcements, screenReaderInstructions: { draggable: t('CardArranger.instructions') } }}>
      {page_}
      <DragOverlay>{activeId ? <div className="rounded-xl border-2 border-tungsten bg-surface px-4 py-3 text-sm font-medium shadow-xl">{labelOf(activeId)} <span className="text-muted">· {colLabelOf(activeId)}</span></div> : null}</DragOverlay>
    </DndContext>
  );
}

function Column({ id, label, ids, children }: { id: string; label: string; ids: string[]; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  const { t } = useT('cardLayout');
  return (
    <SortableContext id={id} items={ids} strategy={verticalListSortingStrategy}>
      <div ref={setNodeRef} role="list" aria-label={t('Column.cards', { column: label })} className={clsx('flex min-h-24 flex-col gap-5 rounded-xl', isOver && 'outline outline-2 outline-dashed outline-tungsten/60')}>
        {children}
        {ids.length === 0 && <p className="grid min-h-24 place-items-center rounded-xl border border-dashed border-line text-sm text-muted">{t('Column.dropHere')}</p>}
      </div>
    </SortableContext>
  );
}

function SortableCard({ id, label, place, onUp, onDown, otherColumns, children }: {
  id: string; label: string; place: string; onUp?: () => void; onDown?: () => void; otherColumns: { label: string; go: () => void }[]; children: React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const { t } = useT('cardLayout');
  const small = 'rounded-md px-2 py-1 text-xs text-text/90 hover:bg-surface-2 disabled:opacity-40';
  return (
    <div ref={setNodeRef} role="listitem" style={{ transform: CSS.Transform.toString(transform), transition }}
      className={clsx('rounded-xl outline outline-2 outline-dashed outline-tungsten/40', isDragging && 'opacity-40')}>
      <div className="flex flex-wrap items-center gap-1 rounded-t-xl bg-surface-2/80 px-2 py-1.5">
        <button ref={setActivatorNodeRef} type="button" {...attributes} {...listeners} aria-label={t('SortableCard.handle', { card: label, place })}
          className="cursor-grab touch-none rounded-md p-1.5 text-tungsten hover:bg-surface active:cursor-grabbing">
          <GripIcon className="size-4" />
        </button>
        <span className="mr-auto text-sm rtl:ml-auto rtl:mr-0 font-medium">{label}</span>
        <button type="button" className={small} disabled={!onUp} onClick={onUp} aria-label={t('SortableCard.moveUpLabel', { card: label })}>{t('SortableCard.up')}</button>
        <button type="button" className={small} disabled={!onDown} onClick={onDown} aria-label={t('SortableCard.moveDownLabel', { card: label })}>{t('SortableCard.down')}</button>
        {otherColumns.map((c) => <button key={c.label} type="button" className={small} onClick={c.go} aria-label={t('SortableCard.moveToLabel', { card: label, column: c.label })}>{t('SortableCard.moveTo', { column: c.label.toLowerCase() })}</button>)}
      </div>
      {/* Inert while arranging, so a press moves the card instead of opening a link inside it. */}
      <div inert className="select-none">{children}</div>
    </div>
  );
}

export function GripIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className={className} fill="currentColor">
      {[3, 8, 13].flatMap((y) => [5, 11].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" />))}
    </svg>
  );
}
