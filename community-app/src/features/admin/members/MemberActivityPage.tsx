/**
 * A member's activity page (switch member_activity_page, off to start; ACT-001): everything on their record, newest
 * first, with a filter button for each kind of activity that has entries. Opened from "Activity" on a member's card in
 * Admin › Members (and from a reported member in the Moderation queue). The Super Admin sees every filter; a moderator sees Moderation only. The chosen filter stays in the
 * address (?filter=), so a link or a reload keeps it. Times show in the viewer's own time zone. Nothing private is sent
 * here: no ballot choices, no direct-message text, no blocks (cloudflare/data/src/modules/memberActivityPage.js).
 */
import { useInfiniteQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Link, useParams, useSearchParams } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { fmtDateTime, useT } from '@/core/i18n';
import {
  getMemberActivity, isActivityFilter, memberActivityPageOn, type ActivityEntry, type ActivityFilterOrAll, type ActivityPage,
} from '@/core/memberActivity';
import { canModerate, isSuperAdmin } from '@/core/permissions';
import { Button, Card, EmptyState, PageHeader, Skeleton, TextArrow } from '@/design-system';
import { NotFound } from '@/features/misc/NotFound';

type T = ReturnType<typeof useT>['t'];

class ActivityError extends Error { constructor(readonly code: string) { super(code); } }

/** Who did it, in plain words: the member, the AI Moderator, a staff member by name, or someone else. */
export function actorLabel(t: T, e: ActivityEntry): string {
  const a = e.actor;
  if (a.type === 'staff') return a.name ? t('actor.staff', { name: a.name }) : t('actor.staffUnnamed');
  if (a.type === 'person') return a.name ? t('actor.person', { name: a.name }) : t('actor.personUnnamed');
  return t(`actor.${a.type}`);
}

/** What happened, in plain words. */
export function describe(t: T, e: ActivityEntry): string {
  const d = e.details;
  if (e.kind === 'audit') {
    const action = d.action ?? '';
    if (d.area === 'member_activity' && action) {
      if ((action === 'member_warning' || action === 'member_suspended') && d.level == null) return t(`actions.${action}_plain`);
      return t(`actions.${action}`, { level: d.level, defaultValue: d.text ?? t('kinds.unknown') });
    }
    return d.text ? t('kinds.audit', { text: d.text }) : t('kinds.unknown');
  }
  if (e.kind === 'post') return d.title ? t('kinds.postTitled', { title: d.title }) : t('kinds.post');
  if (e.kind === 'project_created' || e.kind === 'project_joined') return t(`kinds.${e.kind}`, { title: d.title ?? '' });
  return t(`kinds.${e.kind}`, { defaultValue: t('kinds.unknown') });
}

function Entry({ e }: { e: ActivityEntry }) {
  const { t } = useT('memberActivity');
  return (
    <li data-testid="activity-entry" data-category={e.category} className="relative ps-5">
      <span aria-hidden className={clsx('absolute -start-[5px] top-1.5 size-2.5 rounded-full', e.staff ? 'bg-tungsten' : 'bg-muted')} />
      <time dateTime={e.at} className="label-caps text-[11px] text-muted">
        {fmtDateTime(e.at, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}
      </time>
      <p className="mt-0.5 font-medium">{describe(t, e)}</p>
      <p className="text-sm text-muted">
        {t('by', { actor: actorLabel(t, e) })}
        {e.details.removed && <> · {t('removed')}</>}
      </p>
      {e.reason && <p className="mt-1 text-sm">{t('reason', { reason: t(`reasons.${e.reason}`, { defaultValue: e.reason }) })}</p>}
      {e.details.postId && e.kind !== 'audit' && !e.details.removed && (
        <Link to={`/posts/${e.details.postId}`} className="text-xs font-medium text-tungsten underline-offset-2 hover:underline">{t('openPost')}</Link>
      )}
    </li>
  );
}

export function MemberActivityPage() {
  const { t } = useT('memberActivity');
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { viewer, account } = useViewer();
  const superAdmin = isSuperAdmin(viewer);
  const staff = superAdmin || canModerate(viewer);
  const asked = params.get('filter');
  // A moderator's page is the Moderation filter; anything else in the address falls back to it.
  const filter: ActivityFilterOrAll = !superAdmin ? 'moderation' : isActivityFilter(asked) ? asked : 'all';
  const on = memberActivityPageOn();
  // Moderators reach the page from the Moderation queue; the Super Admin from Admin › Members.
  const backTo = superAdmin ? '/admin?tab=members' : '/moderation';
  const backLabel = superAdmin ? t('back') : t('backModeration');

  const q = useInfiniteQuery({
    queryKey: ['member-activity', account.id, id, filter],
    enabled: on && staff && Boolean(id),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }): Promise<ActivityPage> => {
      const r = await getMemberActivity(viewer, id, filter, pageParam);
      if (!r.ok) throw new ActivityError(r.error);
      return r.value;
    },
    getNextPageParam: (last) => last.next,
    retry: false,
  });

  if (!on) return <NotFound />;
  if (!staff) return <EmptyState page title={t('forbidden')} />;
  const err = q.error instanceof ActivityError ? q.error.code : q.error ? 'failed' : null;
  if (err === 'off') return <NotFound />;
  if (err) return <EmptyState page title={t(err === 'not_found' ? 'notFound' : err === 'forbidden' ? 'forbidden' : 'failed')} action={<Link to={backTo} className="text-sm font-medium text-tungsten hover:underline">{backLabel}</Link>} />;

  const first = q.data?.pages[0];
  const entries = q.data?.pages.flatMap((p) => p.entries) ?? [];
  const chips: ActivityFilterOrAll[] = first ? (superAdmin ? ['all', ...first.filters.map((f) => f.id)] : first.filters.map((f) => f.id)) : [];
  const choose = (f: ActivityFilterOrAll) => {
    const next = new URLSearchParams(params);
    if (f === 'all') next.delete('filter'); else next.set('filter', f);
    setParams(next, { replace: true });
  };

  return (
    <div className="mx-auto max-w-3xl" data-testid="member-activity-page">
      <Link to={backTo} className="label-caps text-xs text-tungsten hover:underline"><TextArrow to="back" /> {backLabel}</Link>
      <PageHeader title={first ? t('title', { name: first.member.name }) : t('titleLoading')}>
        <p>{t('intro')}</p>
        {!superAdmin && <p className="mt-1 text-sm">{t('moderatorNote')}</p>}
      </PageHeader>
      {chips.length > 0 && (
        <div role="group" aria-label={t('filtersLabel')} className="mb-6 flex flex-wrap gap-2" data-testid="activity-filters">
          {chips.map((f) => (
            <button key={f} type="button" aria-pressed={f === filter} onClick={() => choose(f)} data-filter={f}
              className={clsx('rounded-full border px-4 py-2 text-sm font-medium transition-colors',
                f === filter ? 'border-tungsten bg-tungsten text-ink' : 'border-line text-text hover:border-tungsten')}>
              {t(`filters.${f}`)}
            </button>
          ))}
        </div>
      )}
      <Card className="p-5 sm:p-6">
        {!first ? <Skeleton className="h-40" /> : (
          <>
            <p className="mb-4 text-sm text-muted" aria-live="polite">{t('count', { count: first.total })}</p>
            {entries.length === 0 ? <p className="text-sm">{t('empty')}</p> : (
              <ol className="ms-1 flex flex-col gap-5 border-s border-line" aria-label={t(`filters.${filter}`)}>
                {entries.map((e) => <Entry key={e.id} e={e} />)}
              </ol>
            )}
            {q.hasNextPage && (
              <div className="mt-6 flex justify-center">
                <Button type="button" variant="secondary" disabled={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
                  {q.isFetchingNextPage ? t('loading') : t('loadMore')}
                </Button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
