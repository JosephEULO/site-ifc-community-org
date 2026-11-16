import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Link, NavLink } from 'react-router';
import { CONNECTIONS_VIEWS, getMyConnections, NO_CONNECTIONS, type ConnectionEntry, type ConnectionsView } from '@/core/connections';
import { BACKEND } from '@/core/api/backend';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import { rankedRoleLabels } from '@/core/taxonomy';
import type { RoleSelection } from '@/core/types';
import { Avatar, Button, ButtonLink, Card, EmptyState, MockBadge, PageHeader, Skeleton } from '@/design-system';
import { ConnectButton } from './ConnectButton';
import { useConnectionAction } from './useConnections';

const EMPTY: Record<ConnectionsView, { title: string; body: string }> = {
  connections: { title: 'No connections yet', body: 'Press Connect on a member’s card or profile. Once they accept, they show up here.' },
  received: { title: 'No requests waiting', body: 'When someone asks to connect with you, you can accept or decline here.' },
  sent: { title: 'Nothing sent', body: 'Requests you send wait here until the other person answers.' },
};

/**
 * Connections (Builder 2, 2026-11-16): your connections, the requests waiting for you, and the ones you sent. Works in
 * every layout. Only you and the other person ever see a request.
 */
export function ConnectionsPage({ view }: { view: ConnectionsView }) {
  const { viewer, account } = useViewer();
  const signedIn = Boolean(viewer.member);
  const { data = NO_CONNECTIONS, isLoading } = useQuery({ queryKey: ['connections', account.id], queryFn: () => getMyConnections(viewer), enabled: signedIn });
  if (!signedIn) {
    return <EmptyState page title="Sign in to see your connections" action={<ButtonLink to="/sign-in">Sign in</ButtonLink>}>Connect with the filmmakers, actors and crew you meet here.</EmptyState>;
  }
  const list = view === 'connections' ? data.connections : view === 'received' ? data.received : data.sent;
  const counts: Record<ConnectionsView, number> = { connections: data.connections.length, received: data.received.length, sent: data.sent.length };
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Your network" title="Connections" actions={BACKEND !== 'supabase' ? <MockBadge>Sample connections</MockBadge> : undefined}>
        The people you’ve connected with across the Collective. <Link to="/members" className="text-tungsten hover:underline">Find members</Link> to connect with more.
      </PageHeader>
      <nav aria-label="Connections" className="flex flex-wrap gap-2">
        {CONNECTIONS_VIEWS.map((v) => (
          <NavLink key={v.id} to={v.path} end
            className={clsx('rounded-full border px-4 py-1.5 text-sm', v.id === view ? 'border-tungsten bg-tungsten-soft font-semibold text-tungsten' : 'border-line text-text/85 hover:text-tungsten')}>
            {v.label}{counts[v.id] > 0 && <span className="ml-1.5 tabular-nums">({counts[v.id]})</span>}
          </NavLink>
        ))}
      </nav>
      <h2 className="sr-only">{CONNECTIONS_VIEWS.find((v) => v.id === view)!.label}</h2>
      {isLoading ? <Skeleton className="h-64" /> : list.length === 0 ? (
        <EmptyState title={EMPTY[view].title} action={view === 'connections' ? <ButtonLink to="/members" variant="secondary">Browse members</ButtonLink> : undefined}>{EMPTY[view].body}</EmptyState>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {list.map((e) => <Row key={e.requestId} entry={e} view={view} />)}
          </ul>
        </Card>
      )}
    </div>
  );
}

const small = 'inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm hover:border-tungsten hover:text-tungsten disabled:opacity-60';

function Row({ entry, view }: { entry: ConnectionEntry; view: ConnectionsView }) {
  const m = entry.member;
  const action = useConnectionAction();
  const roles = rankedRoleLabels(m.roleIds.map((roleId, i) => ({ roleId, rank: (i + 1) as RoleSelection['rank'] }))).map((r) => r.label);
  const line = [roles.slice(0, 2).join(', '), m.location].filter(Boolean).join(' • ');
  const when = view === 'connections' ? `Connected ${timeAgo(entry.at)}` : view === 'received' ? `Asked ${timeAgo(entry.at)}` : `Sent ${timeAgo(entry.at)}`;
  return (
    <li className="flex flex-wrap items-center gap-4 px-4 py-4 sm:px-5">
      <Link to={`/members/${m.handle}`} aria-hidden tabIndex={-1} className="shrink-0"><Avatar member={m} size="md" /></Link>
      <div className="min-w-0 flex-1">
        <Link to={`/members/${m.handle}`} className="font-medium hover:text-tungsten">{m.displayName}</Link>
        {line && <p className="text-sm text-text/85">{line}</p>}
        <p className="text-xs text-muted">{when}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {view === 'received' && (
          <>
            <Button type="button" disabled={action.pending} onClick={() => action.run({ kind: 'answer', requestId: entry.requestId, accept: true })} aria-label={`Accept ${m.displayName}’s request`}>Accept</Button>
            <Button type="button" variant="secondary" disabled={action.pending} onClick={() => action.run({ kind: 'answer', requestId: entry.requestId, accept: false })} aria-label={`Decline ${m.displayName}’s request`}>Decline</Button>
          </>
        )}
        {view === 'sent' && (
          <button type="button" className={small} disabled={action.pending} onClick={() => action.run({ kind: 'remove', memberId: m.id })} aria-label={`Withdraw your request to ${m.displayName}`}>Withdraw</button>
        )}
        {view === 'connections' && (
          <>
            <ConnectButton member={m} className={small} fallback={null} />
            <button type="button" className={clsx(small, 'text-text/85')} disabled={action.pending} onClick={() => action.run({ kind: 'remove', memberId: m.id })} aria-label={`Remove ${m.displayName} from your connections`}>Remove</button>
          </>
        )}
      </div>
      {action.error && <p role="alert" className="w-full text-sm text-danger">{action.error}</p>}
    </li>
  );
}
