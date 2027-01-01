import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Link, NavLink } from 'react-router';
import { CONNECTIONS_VIEWS, getMyConnections, NO_CONNECTIONS, type ConnectionEntry, type ConnectionsView } from '@/core/connections';
import { IS_LIVE } from '@/core/api/backend';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import { rankedRoleLabels } from '@/core/taxonomy';
import type { RoleSelection } from '@/core/types';
import { AiBadge, showsAiTag, Avatar, Button, ButtonLink, EmptyState, MockBadge, PageHeader, Skeleton } from '@/design-system';
import { MemberCardGrid } from '@/features/studio/members/MemberCardGrid';
import { ConnectButton } from './ConnectButton';
import { useConnectionAction } from './useConnections';
import { Trans, useT } from '@/core/i18n';

/**
 * Connections (Builder 2, 2026-11-16): your connections, the requests waiting for you, and the ones you sent. Works in
 * every layout. Only you and the other person ever see a request.
 */
export function ConnectionsPage({ view }: { view: ConnectionsView }) {
  const { viewer, account } = useViewer();
  const signedIn = Boolean(viewer.member);
  const { t } = useT('connections');
  const { data = NO_CONNECTIONS, isLoading } = useQuery({ queryKey: ['connections', account.id], queryFn: () => getMyConnections(viewer), enabled: signedIn });
  if (!signedIn) {
    return <EmptyState page title={t('ConnectionsPage.signIn')} action={<ButtonLink to="/sign-in">{t('ConnectionsPage.signInButton')}</ButtonLink>}>{t('ConnectionsPage.signInBody')}</EmptyState>;
  }
  const list = view === 'connections' ? data.connections : view === 'received' ? data.received : data.sent;
  const counts: Record<ConnectionsView, number> = { connections: data.connections.length, received: data.received.length, sent: data.sent.length };
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow={t('ConnectionsPage.eyebrow')} title={t('ConnectionsPage.title')} actions={!IS_LIVE ? <MockBadge>{t('ConnectionsPage.sample')}</MockBadge> : undefined}>
        <Trans t={t} i18nKey="ConnectionsPage.intro" components={{ a: <Link to="/members" className="text-tungsten hover:underline" /> }} />
      </PageHeader>
      <nav aria-label={t('ConnectionsPage.title')} className="flex flex-wrap gap-2">
        {CONNECTIONS_VIEWS.map((v) => (
          <NavLink key={v.id} to={v.path} end
            className={clsx('rounded-full border px-4 py-1.5 text-sm', v.id === view ? 'border-tungsten bg-tungsten-soft font-semibold text-tungsten' : 'border-line text-text/85 hover:text-tungsten')}>
            {t(`Views.${v.id}`, { defaultValue: v.label })}{counts[v.id] > 0 && <span className="ms-1.5 tabular-nums">({counts[v.id]})</span>}
          </NavLink>
        ))}
      </nav>
      <h2 className="sr-only">{t(`Views.${view}`, { defaultValue: CONNECTIONS_VIEWS.find((v) => v.id === view)!.label })}</h2>
      {isLoading ? <Skeleton className="h-64" /> : list.length === 0 ? (
        <EmptyState title={t(`Empty.${view}.title`)} action={view === 'connections' ? <ButtonLink to="/members" variant="secondary">{t('ConnectionsPage.browse')}</ButtonLink> : undefined}>{t(`Empty.${view}.body`)}</EmptyState>
      ) : (
        // The Members page's cards (Joey, 2026-11-29: "Members to appear as cards everywhere"); the card's own
        // button is Message, Pending or Accept, and the footer adds when, and Decline or Remove.
        <MemberCardGrid testId="connection-cards" rowsClassName="divide-y divide-line rounded-xl border border-line bg-surface"
          items={list.map((e) => ({ id: e.member.id, row: <Row entry={e} view={view} />, footer: <CardFooter entry={e} view={view} /> }))} />
      )}
    </div>
  );
}

/** Under a connection's card: when, and the choice the card's own button doesn't offer (Decline, Remove). */
function CardFooter({ entry, view }: { entry: ConnectionEntry; view: ConnectionsView }) {
  const m = entry.member;
  const action = useConnectionAction();
  const { t } = useT('connections');
  const when = t(view === 'connections' ? 'Row.connected' : view === 'received' ? 'Row.asked' : 'Row.sent', { ago: timeAgo(entry.at) });
  return (
    <>
      <p className="text-xs text-muted">{when}</p>
      {view === 'received' && (
        <button type="button" className={clsx(small, 'text-text/85')} disabled={action.pending} onClick={() => action.run({ kind: 'answer', requestId: entry.requestId, accept: false })} aria-label={t('Row.declineLabel', { name: m.displayName })}>{t('Row.decline')}</button>
      )}
      {view === 'connections' && (
        <button type="button" className={clsx(small, 'text-text/85')} disabled={action.pending} onClick={() => action.run({ kind: 'remove', memberId: m.id })} aria-label={t('Row.removeLabel', { name: m.displayName })}>{t('common:remove')}</button>
      )}
      {action.error && <p role="alert" className="text-xs text-danger">{action.error}</p>}
    </>
  );
}

const small = 'inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm hover:border-tungsten hover:text-tungsten disabled:opacity-60';

function Row({ entry, view }: { entry: ConnectionEntry; view: ConnectionsView }) {
  const m = entry.member;
  const action = useConnectionAction();
  const { t } = useT('connections');
  const roles = rankedRoleLabels(m.roleIds.map((roleId, i) => ({ roleId, rank: (i + 1) as RoleSelection['rank'] }))).map((r) => r.label);
  const line = [roles.slice(0, 2).join(', '), m.location].filter(Boolean).join(' • ');
  const when = t(view === 'connections' ? 'Row.connected' : view === 'received' ? 'Row.asked' : 'Row.sent', { ago: timeAgo(entry.at) });
  return (
    <li className="flex flex-wrap items-center gap-4 px-4 py-4 sm:px-5">
      <Link to={`/members/${m.handle}`} aria-hidden tabIndex={-1} className="shrink-0"><Avatar member={m} size="md" /></Link>
      <div className="min-w-0 flex-1">
        <Link to={`/members/${m.handle}`} className="font-medium hover:text-tungsten">{m.displayName}{showsAiTag(m) && <AiBadge />}</Link>
        {line && <p className="text-sm text-text/85">{line}</p>}
        <p className="text-xs text-muted">{when}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {view === 'received' && (
          <>
            <Button type="button" disabled={action.pending} onClick={() => action.run({ kind: 'answer', requestId: entry.requestId, accept: true })} aria-label={t('Row.acceptLabel', { name: m.displayName })}>{t('ConnectButton.accept')}</Button>
            <Button type="button" variant="secondary" disabled={action.pending} onClick={() => action.run({ kind: 'answer', requestId: entry.requestId, accept: false })} aria-label={t('Row.declineLabel', { name: m.displayName })}>{t('Row.decline')}</Button>
          </>
        )}
        {view === 'sent' && (
          <button type="button" className={small} disabled={action.pending} onClick={() => action.run({ kind: 'remove', memberId: m.id })} aria-label={t('Row.withdrawLabel', { name: m.displayName })}>{t('Row.withdraw')}</button>
        )}
        {view === 'connections' && (
          <>
            <ConnectButton member={m} className={small} fallback={null} />
            <button type="button" className={clsx(small, 'text-text/85')} disabled={action.pending} onClick={() => action.run({ kind: 'remove', memberId: m.id })} aria-label={t('Row.removeLabel', { name: m.displayName })}>{t('common:remove')}</button>
          </>
        )}
      </div>
      {action.error && <p role="alert" className="w-full text-sm text-danger">{action.error}</p>}
    </li>
  );
}
