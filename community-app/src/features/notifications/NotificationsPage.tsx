import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { deleteNotifications, getNotifications, isModuleOn, markNotificationsRead } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { timeAgo } from '@/core/format';
import type { AppNotification } from '@/core/types';
import { Avatar, Button, ButtonLink, Card, EmptyState, Icon, PageHeader, Skeleton } from '@/design-system';
import { fmtDate, t as tr, Trans, useT } from '@/core/i18n';

/**
 * One line saying what happened, in plain words, in the language on screen. The words for each kind are in
 * locales/<lang>/notifications.json (Text.*); names, Space names and details fill the {{placeholders}}.
 */
export function notificationText(n: AppNotification): string {
  const t = (key: string, opts?: Record<string, unknown>) => tr(`notifications:Text.${key}`, opts);
  // A guide's name carries its tag unless that guide's tag is switched off (Joey, 2026-11-14).
  const who = n.actor ? (n.actor.isAi && !n.actor.aiTagOff ? t('aiName', { name: n.actor.displayName }) : n.actor.displayName) : t('someone');
  const c = n.commentId ? 'Comment' : 'Post';
  switch (n.kind) {
    case 'mention': return t(`mention${c}`, { who });
    case 'reply': return t('reply', { who });
    case 'reaction': return n.reaction ? t('reactionWith', { who, reaction: t(`reactions.${n.reaction}`) }) : t('reaction', { who });
    case 'report_outcome': if (n.link?.startsWith('/projects/')) {
      if (n.detail === 'project_hidden') return t('reportOwnProjectHidden');
      return n.outcome === 'hidden' ? t('reportHiddenProject') : t('reportKeptProject');
    }
    return n.outcome === 'hidden' ? t(`reportHidden${c}`) : t(`reportKept${c}`);
    case 'invite_accepted': return n.space ? t('inviteJoined', { who, space: n.space.name }) : n.detail ? t('inviteAccepted', { who, space: n.detail }) : t('inviteAcceptedYourSpace', { who });
    case 'message': return t('message', { who });
    case 'application': return n.link?.startsWith('/jobs/') ? t('applicationJob', { who }) : t('applicationCasting', { who });
    case 'application_update': return n.detail === 'shortlisted' ? t('applicationShortlisted') : n.detail === 'hired' ? t('applicationHired') : t('applicationNotTaken');
    case 'join_request': return t('joinRequest', { who });
    case 'join_answer': return n.detail === 'accepted' ? t('joinAccepted', { who }) : t('joinDeclined', { who });
    case 'film_feedback': return t('filmFeedback', { who });
    case 'film_review': return n.detail === 'listed' ? t('filmListed') : t('filmNotListed');
    case 'film_award': return t('filmAward');
    case 'everyone': return t(`everyone${c}`, { who });
    case 'space_invite': return n.detail ? t('spaceInvite', { who, space: n.detail }) : t('spaceInviteASpace', { who });
    case 'space_request': return n.detail ? t('spaceRequestNamed', { who, name: n.detail }) : t('spaceRequest', { who });
    case 'space_request_answer': return n.detail === 'approved' ? t('spaceRequestApproved') : t('spaceRequestDeclined');
    // Green Rooms: the room's name is the host's, so it's told in the reader's language.
    case 'green_room_made': return t('greenRoomMade');
    case 'green_room_added': return t('greenRoomAdded', { name: n.detail ?? who });
    case 'green_room_request': return t('greenRoomRequest', { who });
    case 'green_room_answer': return n.detail === 'accepted' ? t('greenRoomAccepted', { who }) : t('greenRoomDeclined', { who });
    case 'connection_request': return t('connectionRequest', { who });
    case 'connection_accepted': return t('connectionAccepted', { who });
    case 'builder_points': return t('builderPoints');
    case 'builder_level': return t(`builderLevel.${n.detail === 'beta_builder' || n.detail === 'founding_builder' ? n.detail : 'beta_tester'}`);
    case 'builder_reward': return t(n.detail === 'approved' ? 'builderRewardApproved' : n.detail === 'started' ? 'builderRewardStarted' : n.detail === 'step' ? 'builderRewardStep'
      : n.detail === 'reversed' ? 'builderRewardReversed' : 'builderRewardDeclined');
    case 'hibernation_warning': return t('hibernationWarning', { count: Number(n.detail) || 7 });
    // Member actions: the level and reason come as "L<level>:<reason>"; the member's name is the notice's link target.
    case 'member_sanctioned': return t('memberSanctioned', { level: (n.detail ?? '').slice(1, 2) || '?' });
    case 'sanction_proposed': return t('sanctionProposed', { level: (n.detail ?? '').slice(1, 2) || '?' });
    case 'sanction_needs_confirm': return t('sanctionNeedsConfirm');
    case 'sanction_appeal': return t('sanctionAppeal');
    case 'moderation_reminder': return t('moderationReminder');
    case 'moderation_warning': return t('moderationWarning');
    case 'feedback_update': return t(n.detail === 'idea_done' ? 'feedbackIdeaDone' : n.detail === 'idea_planned' ? 'feedbackIdeaPlanned' : 'feedbackBugFixed');
    case 'usage_alert': return n.detail ? t('usageAlertDetail', { detail: n.detail }) : t('usageAlert');
    case 'guide_crisis': return t('guideCrisis');
    case 'live_now': return n.space ? t('liveIn', { who, space: n.space.name }) : t('live', { who });
    // Independent Crews: one line per detail (approved, declined, invite, request, request_accepted, request_declined, invite_accepted, producer).
    case 'crew': return t(`crew.${n.detail && CREW_DETAILS.has(n.detail) ? n.detail : 'other'}`, { who });
    // Invite-only joining: a new request on the website's sign-up card, for the Super Admins.
    case 'member_request': return t('memberRequest', { name: n.detail ?? '' });
    // approve_after_signup: someone finished the main site's sign-up and waits for the OK.
    case 'member_ready': return t('memberReady', { name: n.detail ?? '' });
    case 'member_requests': return t('memberRequests', { count: Number(n.detail) || 0 });
    case 'chapter_joined': return t('chapterJoined', { chapter: n.detail ?? '' });
    case 'chapter_call': return t(n.detail === 'producer' ? 'chapterCallProducer' : 'chapterCallOthers');
    // The monthly meetup (chapter_meetup_rhythm): a reminder a day before, to members going. Its detail is the event's title.
    case 'chapter_meetup': return t('chapterMeetup', { title: n.detail ?? '' });
    case 'chapter_role': {
      const [what = '', role = 'chapter', date = ''] = (n.detail ?? '').split(':');
      const title = tr(`chapters:Leadership.titles.${role}`);
      if (what === 'approved') return t('chapterRoleApproved', { title });
      // Chapter elections: voting opened, a reminder a day before it closes, an offer to co-produce.
      if (what === 'vote_open') return t('chapterVoteOpen', { title });
      if (what === 'vote_remind') return t('chapterVoteRemind', { title });
      if (what === 'offer') return t('chapterRoleOffer', { title });
      if (what === 'renew') return t('chapterRoleRenew', { title, date: date ? fmtDate(date, { month: 'long', day: 'numeric', year: 'numeric' }) : '' });
      return t('chapterRoleDeclined', { title });
    }
    default: return t('fallback');
  }
}

const CREW_DETAILS = new Set(['approved', 'declined', 'invite', 'request', 'request_accepted', 'request_declined', 'invite_accepted', 'producer']);

function target(n: AppNotification): string | null {
  if (n.link) return n.link;
  if (n.kind === 'invite_accepted' && n.space) return `/spaces/${n.space.slug}`;
  return n.post ? `/posts/${n.post.id}` : null;
}

/**
 * The member's notifications and the actions on them, shared by the Notifications page and the chat window's
 * Notifications tab (messenger_notifications_help), so both read and mark the same list.
 */
export function useMyNotifications() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['notifications', account.id, version], queryFn: () => getNotifications(viewer), enabled: Boolean(viewer.member) });
  const markRead = async (ids?: string[]) => {
    const result = await markNotificationsRead(viewer, ids);
    if (result.ok) {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-count'] });
    }
  };
  // Deleting (delete_notifications_messages, off to start): one, or Clear all, each after a confirm step.
  const canDelete = isModuleOn('delete_notifications_messages');
  const [deleteErrors, setDeleteErrors] = useState<string[]>([]);
  const remove = async (ids?: string[]) => {
    if (!window.confirm(tr(ids ? 'notifications:NotificationsPage.deleteOneConfirm' : 'notifications:NotificationsPage.clearAllConfirm'))) return;
    const result = await deleteNotifications(viewer, ids);
    setDeleteErrors(result.ok ? [] : result.errors);
    if (result.ok) {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['notifications-count'] });
    }
  };
  const unread = (query.data ?? []).filter((n) => !n.read).length;
  return { data: query.data, isLoading: query.isLoading, unread, markRead, canDelete, remove, deleteErrors };
}

/**
 * The list of notifications: who, what happened, when, and a dot while unread. A tap opens the item and marks it
 * read; one with nowhere to go has a Mark read button. compact is the chat window's smaller version.
 */
export function NotificationList({ items, markRead, compact = false, onFollow, onDelete }: {
  items: AppNotification[];
  markRead: (ids?: string[]) => void | Promise<void>;
  /** With delete_notifications_messages on: a Delete button on each row (the hook asks to confirm first). */
  onDelete?: (ids: string[]) => void | Promise<void>;
  compact?: boolean;
  /** Called after a tap that opens an item (the chat window closes itself on small screens). */
  onFollow?: () => void;
}) {
  const { t } = useT('notifications');
  const row = clsx('flex items-start gap-3', compact ? 'px-3 py-2.5' : 'px-4 py-3');
  return (
    <ul aria-label={t('NotificationsPage.all')} className="divide-y divide-line">
      {items.map((n) => {
        const href = target(n);
        const text = notificationText(n);
        const body = (
          <>
            {n.actor ? <Avatar member={n.actor} size="sm" /> : <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-[22%] bg-surface-2 text-tungsten"><Icon name="admin" className="size-4" /></span>}
            <span className="min-w-0 flex-1">
              <span className={clsx('block break-words', compact ? 'text-[13px] leading-snug' : 'text-sm', !n.read && 'font-semibold')}>{!n.read && <span className="sr-only">{t('NotificationsPage.unreadPrefix')} </span>}{text}</span>
              {n.post && <span className="mt-0.5 block truncate text-xs text-muted">“{n.post.excerpt}”{n.post.spaceName ? ` · ${n.post.spaceName}` : ''}</span>}
              <time dateTime={n.createdAt} className={clsx('mt-0.5 block text-muted', compact ? 'text-[11px]' : 'text-xs')}>{timeAgo(n.createdAt)}</time>
            </span>
            {!n.read && <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-tungsten" />}
          </>
        );
        return (
          <li key={n.id} className={clsx(onDelete && 'flex items-stretch')}>
            {href
              ? <Link to={href} onClick={() => { if (!n.read) void markRead([n.id]); onFollow?.(); }} className={clsx(row, onDelete && 'min-w-0 flex-1', 'transition hover:bg-surface-2 focus-visible:bg-surface-2')}>{body}</Link>
              : <div className={clsx(row, onDelete && 'min-w-0 flex-1')}>{body}{!n.read && <button type="button" onClick={() => void markRead([n.id])} className="label-caps shrink-0 text-xs text-tungsten hover:underline">{t('NotificationsPage.markRead')}</button>}</div>}
            {onDelete && (
              <button type="button" onClick={() => void onDelete([n.id])} aria-label={`${t('NotificationsPage.deleteOne')}: ${text}`} title={t('NotificationsPage.deleteOne')}
                className={clsx('grid shrink-0 place-items-center text-muted transition hover:text-tungsten focus-visible:text-tungsten', compact ? 'w-9' : 'w-11')}>
                <Icon name="trash" className="size-4" />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Your notifications: tags, comments, reactions, report outcomes and invite links used. */
export function NotificationsPage() {
  const { viewer } = useViewer();
  const { t } = useT('notifications');
  const { data, isLoading, unread, markRead, canDelete, remove, deleteErrors } = useMyNotifications();

  if (!viewer.member) {
    return <EmptyState page title={t('NotificationsPage.signInTitle')} action={<ButtonLink to="/sign-in">{t('NotificationsPage.signIn')}</ButtonLink>}>{t('NotificationsPage.signInBody')}</EmptyState>;
  }
  if (isLoading || !data) return <Skeleton className="h-64" />;

  return (
    <div className="ifc-reading flex flex-col gap-6">
      <PageHeader eyebrow={t('NotificationsPage.eyebrow')} title={t('NotificationsPage.title')} actions={unread > 0 || (canDelete && data.length > 0) ? (
        <div className="flex flex-wrap gap-2">
          {unread > 0 && <Button type="button" variant="secondary" onClick={() => markRead()}>{t('NotificationsPage.markAllRead')}</Button>}
          {canDelete && data.length > 0 && <Button type="button" variant="ghost" onClick={() => void remove()}>{t('NotificationsPage.clearAll')}</Button>}
        </div>
      ) : undefined}>
        {unread ? t('NotificationsPage.unread', { count: unread }) : t('NotificationsPage.caughtUp')}{' '}
        <Trans t={t} i18nKey="NotificationsPage.chooseInSettings" components={{ a: <Link to="/settings" className="text-tungsten hover:underline" /> }} />
      </PageHeader>
      <h2 className="sr-only">{t('NotificationsPage.all')}</h2>
      {data.length === 0 ? (
        <EmptyState title={t('NotificationsPage.emptyTitle')}>{t('NotificationsPage.emptyBody')}</EmptyState>
      ) : (
        <Card className="p-0"><NotificationList items={data} markRead={markRead} onDelete={canDelete ? remove : undefined} /></Card>
      )}
      {deleteErrors.length > 0 && <p role="alert" className="text-sm text-danger">{deleteErrors.join(' ')}</p>}
    </div>
  );
}
