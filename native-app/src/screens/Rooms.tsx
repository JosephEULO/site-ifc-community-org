import { useMemo } from 'react';
import type { Room } from '@/core/types';
import { ListDetail } from '@/navigation/ListDetail';
import { usePane } from '@/navigation/pane';
import { useRooms } from '@/state/data';
import { itemKey, useApp } from '@/state/store';
import { Choice } from '@/ui/controls';
import { RoomCard } from '@/ui/cards';
import { Notice, stateOf } from '@/ui/Notice';
import { PageTop } from '@/ui/PageTop';
import { PlaceList } from '@/ui/PlaceList';

/** Yours first, then the ones with something new, then the busiest. */
const inOrder = (rooms: Room[]) => [...rooms].sort((a, b) => Number(b.joined) - Number(a.joined) || Number(b.hasNew) - Number(a.hasNew) || b.memberCount - a.memberCount);

export function Rooms() {
  const rooms = useRooms();
  const first = inOrder(rooms.data ?? [])[0];
  return <ListDetail tab="rooms" standIn={first ? { kind: 'room', id: first.id } : null} list={<RoomList />} />;
}

function RoomList() {
  const p = usePane();
  const rooms = useRooms();
  const columns = p.width >= 600 ? 2 : 1, gap = 12;
  const card = (p.width - p.right - p.margin * 2 - gap * (columns - 1)) / columns;
  const view = useApp((s) => s.roomsView); const setView = useApp((s) => s.setRoomsView);
  const shown = useMemo(() => inOrder(rooms.data ?? []).filter((r) => view === 'all' || r.joined), [rooms.data, view]);
  return (
    <PlaceList refresh={rooms.refetch} items={shown} keyOf={(r) => r.id} columns={columns} gap={gap} padded
      header={<PageTop title="Find your *Room*" words="Small places for one craft at a time."><Choice label="Which Rooms" value={view} onChange={setView} options={[{ value: 'all', label: 'All Rooms' }, { value: 'mine', label: 'Yours' }]} /></PageTop>}
      empty={stateOf(rooms) ?? <Notice icon="spaces" title="No Rooms yet" words="Join one and it will wait for you here." action={{ label: 'See all Rooms', onPress: () => setView('all') }} />}
      render={(room) => <RoomCard room={room} width={card} marked={p.marked === itemKey({ kind: 'room', id: room.id })} />} />
  );
}
