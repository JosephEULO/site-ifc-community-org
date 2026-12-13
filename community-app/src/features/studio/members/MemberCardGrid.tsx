/**
 * Members as the Members page's own cards, anywhere a page lists people (Joey, 2026-11-29: "I want Members to appear
 * as cards everywhere in the community"). Pages that hold only part of a member (a connection, a saved id) get the
 * full card data here, the same way search results do; until a card's data arrives, or while the Members page's
 * switch is off (the cards carry its Save and Connect), the page's own short row shows instead.
 */
import { useQuery } from '@tanstack/react-query';
import { Fragment, type ReactNode } from 'react';
import { isModuleOn } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { getSavedMembers, getSpotlight } from '@/core/directory';
import { useMembersById } from '@/core/members/useMembersById';
import type { Member } from '@/core/types';
import { MemberCard } from './MembersParts';

/** The grid the Members page uses, so cards are the same size everywhere. */
export const MEMBER_CARD_GRID = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4';

/** Whether cards show at all: they carry the Members page's Save and Connect, so they follow its switch. */
export const memberCardsOn = () => isModuleOn('members');

/** Saved and Spotlight lists with the Members page's cache keys, so a card's Save and staff menu match it. */
export function useCardLists(enabled = true) {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const on = enabled && Boolean(viewer.member);
  const { data: saved = [] } = useQuery({ queryKey: ['saved-members', account.id, version], queryFn: () => getSavedMembers(viewer), enabled: on });
  const { data: spotlight = [] } = useQuery({ queryKey: ['member-spotlight', account.id, version], queryFn: () => getSpotlight(viewer), enabled: on });
  const savedSet = new Set(saved);
  const spotSet = new Set(spotlight.map((p) => p.memberId));
  return { isSaved: (id: string) => savedSet.has(id), inSpotlight: (id: string) => spotSet.has(id) };
}

export type CardItem = {
  id: string;
  /** The full member when the page already has it; otherwise it is fetched by id. */
  member?: Member;
  /** The page's own short row: while the switch is off, and while this card's data loads. Must be an <li>. */
  row: ReactNode;
  footer?: ReactNode;
};

export function MemberCardGrid({ items, className = MEMBER_CARD_GRID, testId = 'member-card-grid', roleTo, rowsClassName }: {
  items: CardItem[];
  className?: string;
  testId?: string;
  roleTo?: (roleId: string) => string;
  /** The list's class while it shows the short rows (switch off). */
  rowsClassName?: string;
}) {
  const on = memberCardsOn();
  const lists = useCardLists(on);
  const missing = on ? items.filter((i) => !i.member).map((i) => i.id) : [];
  const fetched = useMembersById(missing);
  if (!on) return <ul className={rowsClassName ?? className} data-testid={testId}>{items.map((i) => <Fragment key={i.id}>{i.row}</Fragment>)}</ul>;
  return (
    <ul className={className} data-testid={testId}>
      {items.map((i) => {
        const member = i.member ?? fetched.get(i.id);
        return member
          ? <MemberCard key={i.id} member={member} saved={lists.isSaved(i.id)} inSpotlight={lists.inSpotlight(i.id)} layout="grid" roleTo={roleTo} footer={i.footer} />
          : <Fragment key={i.id}>{i.row}</Fragment>;
      })}
    </ul>
  );
}
