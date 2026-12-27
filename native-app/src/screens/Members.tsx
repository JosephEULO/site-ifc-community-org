import { useDeferredValue } from 'react';
import { columnsFor } from '@/core/layout';
import { ListDetail } from '@/navigation/ListDetail';
import { usePane } from '@/navigation/pane';
import { useMembers } from '@/state/data';
import { itemKey, useApp } from '@/state/store';
import { MemberCard } from '@/ui/cards';
import { Field } from '@/ui/controls';
import { Notice, stateOf } from '@/ui/Notice';
import { PageTop } from '@/ui/PageTop';
import { PlaceList } from '@/ui/PlaceList';

export function Members() {
  const first = useMembers('').data?.[0];
  return <ListDetail tab="members" standIn={first ? { kind: 'member', id: first.id } : null} list={<MemberGrid />} />;
}

function MemberGrid() {
  const p = usePane();
  const search = useApp((s) => s.search); const setSearch = useApp((s) => s.setSearch);
  const q = useMembers(useDeferredValue(search.trim()));
  return (
    <PlaceList refresh={q.refetch} items={q.data ?? []} keyOf={(m) => m.id} columns={columnsFor(p.width)} gap={12} padded
      header={<PageTop title="Find your *people*"><Field label="Search members" placeholder="A name, a role, a city" icon="search" value={search} onChangeText={setSearch} autoCorrect={false} returnKeyType="search" /></PageTop>}
      empty={stateOf(q) ?? <Notice icon="search" title="Nobody by those words" words="Try a role, like editor, or a city." />}
      render={(m) => <MemberCard member={m} marked={p.marked === itemKey({ kind: 'member', id: m.id })} />} />
  );
}
