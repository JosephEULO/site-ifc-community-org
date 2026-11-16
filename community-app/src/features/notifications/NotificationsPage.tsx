import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Link } from 'react-router';
import { getNotifications, markNotificationsRead } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import type { AppNotification } from '@/core/types';
import { Avatar, Button, ButtonLink, Card, EmptyState, Icon, PageHeader, Skeleton } from '@/design-system';

const reactionWord = { applause: 'Applause', insight: 'Insightful', heart: 'Love' } as const;

/** One line saying what happened, in plain words. */
export function notificationText(n: AppNotification): string {
  // A guide's name carries its tag unless that guide's tag is switched off (Joey, 2026-11-14).
  const who = n.actor ? `${n.actor.displayName}${n.actor.isAi && !n.actor.aiTagOff ? ' (AI)' : ''}` : 'Someone';
  const onWhat = n.commentId ? 'a comment' : 'a post';
  switch (n.kind) {
    case 'mention': return `${who} tagged you in ${onWhat}`;
    case 'reply': return `${who} commented on your post`;
    case 'reaction': return `${who} reacted to your post${n.reaction ? ` with ${reactionWord[n.reaction]}` : ''}`;
    case 'report_outcome': if (n.link?.startsWith('/projects/')) {
      if (n.detail === 'project_hidden') return 'Moderators hid your project after a report. Only you and the moderators can see it.';
      return n.outcome === 'hidden' ? 'Moderators hid the project you reported. Thank you.' : 'Moderators looked at the project you reported and left it up.';
    }
    return n.outcome === 'hidden'
      ? `Moderators hid the ${n.commentId ? 'comment' : 'post'} you reported. Thank you.`
      : `Moderators looked at the ${n.commentId ? 'comment' : 'post'} you reported and left it up.`;
    case 'invite_accepted': return n.space ? `${who} joined ${n.space.name} through your invite link` : `${who} accepted your invite to ${n.detail ?? 'your Space'}`;
    case 'message': return `${who} sent you a message`;
    case 'application': return `${who} applied to your ${n.link?.startsWith('/jobs/') ? 'job' : 'casting call'}`;
    case 'application_update': return `Your application was ${n.detail === 'shortlisted' ? 'shortlisted' : n.detail === 'hired' ? 'chosen: you’re hired' : 'not taken this time'}`;
    case 'join_request': return `${who} asked to join your project`;
    case 'join_answer': return n.detail === 'accepted' ? `${who} added you to their project team` : `${who} didn’t add you to their project this time`;
    case 'film_feedback': return `${who} left feedback on your film`;
    case 'film_review': return n.detail === 'listed' ? 'Your film is now showing in the Screening room' : 'Moderators didn’t list your film in the Screening room this time';
    case 'film_award': return 'Your film won an award';
    case 'everyone': return `${who} mentioned @everyone in ${onWhat}`;
    case 'space_invite': return `${who} invited you to join ${n.detail ?? 'a Space'}`;
    case 'space_request': return `${who} asked for a new Space${n.detail ? `: ${n.detail}` : ''}`;
    case 'space_request_answer': return n.detail === 'approved' ? 'Your Space request was approved. Your new Space is ready.' : 'Your Space request wasn’t approved this time';
    case 'connection_request': return `${who} wants to connect with you`;
    case 'connection_accepted': return `${who} accepted your connection request`;
    case 'usage_alert': return n.detail ? `${n.detail}. Check the cap in Admin, Live.` : 'Video calls are nearing this month’s cap. Check Admin, Live.';
    case 'live_now': return `${who} is live${n.space ? ` in ${n.space.name}` : ''}`;
    default: return 'Something new for you';
  }
}

function target(n: AppNotification): string | null {
  if (n.link) return n.link;
  if (n.kind === 'invite_accepted' && n.space) return `/spaces/${n.space.slug}`;
  return n.post ? `/posts/${n.post.id}` : null;
}

/** Your notifications: tags, comments, reactions, report outcomes and invite links used. */
export function NotificationsPage() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['notifications', account.id, version], queryFn: () => getNotifications(viewer), enabled: Boolean(viewer.member) });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
    queryClient.invalidateQueries({ queryKey: ['notifications-count'] });
  };
  const markRead = async (ids?: string[]) => {
    const result = await markNotificationsRead(viewer, ids);
    if (result.ok) refresh();
  };

  if (!viewer.member) {
    return <EmptyState page title="Sign in to see notifications" action={<ButtonLink to="/sign-in">Sign in</ButtonLink>}>Tags, comments on your posts and other updates show up here.</EmptyState>;
  }
  if (isLoading || !data) return <Skeleton className="h-64" />;
  const unread = data.filter((n) => !n.read).length;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="For you" title="Notifications" actions={unread > 0 ? <Button type="button" variant="secondary" onClick={() => markRead()}>Mark all as read</Button> : undefined}>
        {unread ? `${unread} unread.` : 'You’re all caught up.'} Choose what you hear about in <Link to="/settings" className="text-tungsten hover:underline">Settings</Link>.
      </PageHeader>
      <h2 className="sr-only">All notifications</h2>
      {data.length === 0 ? (
        <EmptyState title="Nothing yet">When someone tags you, comments on your post or reacts to it, you’ll see it here.</EmptyState>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {data.map((n) => {
              const href = target(n);
              const text = notificationText(n);
              const body = (
                <>
                  {n.actor ? <Avatar member={n.actor} size="sm" /> : <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-[22%] bg-surface-2 text-tungsten"><Icon name="admin" className="size-4" /></span>}
                  <span className="min-w-0 flex-1">
                    <span className={clsx('block text-sm', !n.read && 'font-semibold')}>{!n.read && <span className="sr-only">Unread: </span>}{text}</span>
                    {n.post && <span className="mt-0.5 block truncate text-xs text-muted">“{n.post.excerpt}”{n.post.spaceName ? ` · ${n.post.spaceName}` : ''}</span>}
                    <time dateTime={n.createdAt} className="mt-0.5 block text-xs text-muted">{timeAgo(n.createdAt)}</time>
                  </span>
                  {!n.read && <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-tungsten" />}
                </>
              );
              return (
                <li key={n.id}>
                  {href
                    ? <Link to={href} onClick={() => { if (!n.read) void markRead([n.id]); }} className="flex items-start gap-3 px-4 py-3 transition hover:bg-surface-2 focus-visible:bg-surface-2">{body}</Link>
                    : <div className="flex items-start gap-3 px-4 py-3">{body}{!n.read && <button type="button" onClick={() => markRead([n.id])} className="label-caps shrink-0 text-xs text-tungsten hover:underline">Mark read</button>}</div>}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
