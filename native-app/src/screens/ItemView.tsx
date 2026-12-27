import type { Item } from '@/state/store';
import { useMe } from '@/state/session';
import { Compose } from './Compose';
import { MemberPage } from './MemberPage';
import { PostPage } from './PostPage';
import { RoomPage } from './RoomPage';
import { Thread } from './Thread';

export function ItemView({ item }: { item: Item }) {
  const me = useMe();
  switch (item.kind) {
    case 'post': return <PostPage id={item.id} roomId={item.roomId} />;
    case 'room': return <RoomPage id={item.id} />;
    case 'member': return <MemberPage id={item.id} />;
    case 'me': return <MemberPage id={me.id} />;
    case 'thread': return <Thread memberId={item.memberId} />;
    case 'compose': return <Compose roomId={item.roomId} />;
  }
}
