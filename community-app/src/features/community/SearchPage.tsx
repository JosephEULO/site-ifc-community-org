import { useQuery } from '@tanstack/react-query';
import { useDeferredValue, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { getFeed } from '@/core/api';
import { popularTags, savedPostIds, search, SEARCH_MIN, type SearchResults } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import { useSession } from '@/core/auth/session';
import { eventDate } from '@/core/format';
import { AiBadge, showsAiTag, Avatar, ButtonLink, DateTile, EmptyState, Icon, PageHeader, Reveal, Skeleton } from '@/design-system';
import { PostCard } from '../feed/PostCard';
import { SavedMemberRows, useSavedMembers } from '../studio/members/SavedMembers';
import { useMembersById } from '@/core/members/useMembersById';
import { adminStore } from '@/core/api/adminStore';
import { getSavedMembers, getSpotlight } from '@/core/directory';
import { MemberCard } from '../studio/members/MembersParts';
import { MemberCardGrid } from '../studio/members/MemberCardGrid';
import { Trans, useT } from '@/core/i18n';
import { postKindText, resourceCategoryText } from './labels';
import { SavedMore } from './SavedMore';

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  if (!count) return null;
  return (
    <section aria-label={title} className="mt-8">
      <h2 className="label-caps mb-3 text-muted">{title} <span className="tabular-nums">({count})</span></h2>
      <ul className="flex flex-col gap-2">{children}</ul>
    </section>
  );
}

const rowClass = 'block border border-line bg-surface px-4 py-3 text-sm transition hover:border-tungsten/60';

type FoundMember = NonNullable<SearchResults['members']>[number];

/** One short line per member, the look while the search cards switch is off (and while a card's details load). */
function MemberRow({ m, big = false }: { m: FoundMember; big?: boolean }) {
  return <Link to={`/members/${m.handle}`} className={`${rowClass} flex items-center gap-3`}><Avatar member={m} size={big ? 'row' : 'sm'} /><span className="min-w-0 break-words">{m.displayName}{showsAiTag(m) && <AiBadge />}</span><span dir="ltr" className="text-xs text-muted">@{m.handle}</span></Link>;
}

/**
 * The members a search found. While the search_member_cards switch is on they're the Members page's own cards (Joey,
 * 2026-11-27: "Show them as cards. like in the member section"): big photo, Online sign, name, role and city, skills,
 * Connect. Search sends only names and photos, so the cards' details come in one batch for all of them, in the order
 * found; anyone still loading (or not returned) keeps the short line until they arrive.
 */
function MemberResults({ members }: { members: FoundMember[] }) {
  const { t } = useT('community');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  // The cards carry Save and Connect from the Members page, so they follow its switch too (code check Low 2).
  const cardsOn = adminStore.isModuleOn('search_member_cards') && adminStore.isModuleOn('members');
  const signedIn = Boolean(viewer.member);
  const full = useMembersById(cardsOn ? members.map((m) => m.id) : []);
  // The same lists (and cache keys) the Members page reads, so Save and the staff Spotlight menu match it.
  const { data: saved = [] } = useQuery({ queryKey: ['saved-members', account.id, version], queryFn: () => getSavedMembers(viewer), enabled: cardsOn && signedIn });
  const { data: spotlight = [] } = useQuery({ queryKey: ['member-spotlight', account.id, version], queryFn: () => getSpotlight(viewer), enabled: cardsOn && signedIn });
  if (members.length === 0) return null;
  const title = t('common:members');
  if (!cardsOn) {
    return <Section title={title} count={members.length}>{members.map((m) => <li key={m.id}><MemberRow m={m} /></li>)}</Section>;
  }
  const savedSet = new Set(saved);
  const spotSet = new Set(spotlight.map((p) => p.memberId));
  return (
    <section aria-label={title} className="mt-8">
      <h2 className="label-caps mb-3 text-muted">{title} <span className="tabular-nums">({members.length})</span></h2>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" data-testid="search-member-cards">
        {members.map((m) => {
          const member = full.get(m.id);
          return member
            ? <MemberCard key={m.id} member={member} saved={savedSet.has(m.id)} inSpotlight={spotSet.has(m.id)} layout="grid" />
            : <li key={m.id}><MemberRow m={m} big /></li>;
        })}
      </ul>
    </section>
  );
}

function Results({ r }: { r: SearchResults }) {
  const { t } = useT('community');
  const authors = useMembersById((r.posts ?? []).map((p) => p.authorId));
  const total = (r.posts?.length ?? 0) + (r.members?.length ?? 0) + (r.spaces?.length ?? 0) + (r.events?.length ?? 0) + (r.projects?.length ?? 0) + (r.resources?.length ?? 0) + (r.tags?.length ?? 0);
  if (!total) return <EmptyState level="h2" title={t('SearchPage.nothingFound', { query: r.query })}>{t('SearchPage.nothingFoundHint')}</EmptyState>;
  return (
    <div>
      <p role="status" className="text-sm text-muted">{t('SearchPage.results', { count: total, query: r.query })}</p>
      <Section title={t('SearchPage.tags')} count={r.tags?.length ?? 0}>
        <li className="flex flex-wrap gap-2">{r.tags?.map((tag) => <Link key={tag.tag} to={`/search?q=%23${tag.tag}`} className="border border-line px-3 py-1 text-sm hover:border-tungsten">#{tag.tag} <span className="text-muted">{tag.uses}</span></Link>)}</li>
      </Section>
      <Section title={t('SearchPage.posts')} count={r.posts?.length ?? 0}>
        {r.posts?.map((p) => {
          const author = authors.get(p.authorId);
          return (
            <li key={p.id}><Link to={`/posts/${p.id}`} className={rowClass}>
              {p.title && <span className="block font-medium">{p.title}</span>}
              <span className="line-clamp-2 text-text/90">{p.body.replace(/[*_#>`[\]()]/g, '')}</span>
              <span className="mt-1 block text-xs text-muted">{author?.displayName ?? t('common:member')}{showsAiTag(author) && <AiBadge />}{p.kind !== 'post' ? ` · ${postKindText(p.kind)}` : ''}</span>
            </Link></li>
          );
        })}
      </Section>
      <MemberResults members={r.members ?? []} />
      <Section title={t('SearchPage.spaces')} count={r.spaces?.length ?? 0}>
        {r.spaces?.map((s) => <li key={s.id}><Link to={s.slug === 'lab' ? '/lab' : `/spaces/${s.slug}`} className={rowClass}><span className="font-medium">{s.name}</span> <span className="text-muted">{s.tagline}</span></Link></li>)}
      </Section>
      <Section title={t('SearchPage.events')} count={r.events?.length ?? 0}>
        {r.events?.map((e) => <li key={e.id}><Link to="/events" className={`${rowClass} flex items-center gap-3`}><DateTile iso={e.startsAt} size="sm" eventId={e.id} /><span><span className="font-medium">{e.title}</span> <span className="text-muted">{eventDate(e.startsAt).full} · {e.location}</span></span></Link></li>)}
      </Section>
      <Section title={t('SearchPage.projects')} count={r.projects?.length ?? 0}>
        {r.projects?.map((p) => <li key={p.id}><Link to="/projects" className={rowClass}><span className="font-medium">{p.title}</span> <span className="text-muted">{p.summary}</span></Link></li>)}
      </Section>
      <Section title={t('SearchPage.resources')} count={r.resources?.length ?? 0}>
        {r.resources?.map((x) => <li key={x.id}><Link to={`/resources#${x.id}`} className={rowClass}><span className="font-medium">{x.title}</span> <span className="text-muted">{resourceCategoryText(x.categoryId)}</span></Link></li>)}
      </Section>
    </div>
  );
}

/** Search across everything the person may see (milestone 8). */
export function SearchPage() {
  const { t } = useT('community');
  const { viewer, account } = useViewer();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  useEffect(() => { setQ(params.get('q') ?? ''); }, [params]);
  const deferred = useDeferredValue(q.trim());
  const version = useSession((s) => s.storeVersion);
  const { data, isFetching } = useQuery({ queryKey: ['search', deferred, account.id, version], queryFn: () => search(viewer, deferred), enabled: deferred.length >= SEARCH_MIN });
  const { data: tags } = useQuery({ queryKey: ['popular-tags', account.id], queryFn: () => popularTags(viewer) });
  return (
    <div>
      <PageHeader eyebrow={t('SearchPage.eyebrow')} title={t('common:search')}>{t('SearchPage.intro')}</PageHeader>
      <form role="search" onSubmit={(e) => { e.preventDefault(); setParams(q.trim() ? { q: q.trim() } : {}); }} className="relative">
        <label htmlFor="community-search" className="sr-only">{t('SearchPage.searchLabel')}</label>
        <Icon name="search" className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input
          id="community-search" type="search" value={q} autoFocus onChange={(e) => setQ(e.target.value)}
          placeholder={t('SearchPage.placeholder')}
          className="w-full border border-line bg-[var(--color-input)] py-3.5 ps-11 pe-4 text-sm placeholder:text-muted focus:border-tungsten focus:outline-none"
        />
      </form>
      {!viewer.member && <p className="mt-2 text-xs text-muted"><Trans t={t} i18nKey="SearchPage.signedOut" components={{ a: <Link to="/join" className="text-tungsten hover:underline" /> }} /></p>}
      <div className="mt-6">
        {deferred.length < SEARCH_MIN
          ? tags && tags.length > 0 && (
            <section aria-label={t('SearchPage.popularTags')}>
              <h2 className="label-caps mb-3 text-muted">{t('SearchPage.popularTagsMonth')}</h2>
              <div className="flex flex-wrap gap-2">{tags.map((tag) => <Link key={tag.tag} to={`/search?q=%23${tag.tag}`} className="border border-line px-3 py-1 text-sm hover:border-tungsten">#{tag.tag}</Link>)}</div>
            </section>
          )
          : !data && isFetching ? <Skeleton className="h-32" /> : data ? <Results r={data} /> : null}
      </div>
    </div>
  );
}

/** Posts you saved for later. Only you see this list. */
export function SavedPage() {
  const { t } = useT('community');
  const { viewer, account } = useViewer();
  const { data: ids, isLoading } = useQuery({ queryKey: ['saved', viewer.member?.id], queryFn: () => savedPostIds(viewer), enabled: Boolean(viewer.member) });
  const { data: feed } = useQuery({ queryKey: ['feed', 'all', account.id], queryFn: () => getFeed(viewer) });
  const savedMembers = useSavedMembers();
  if (!viewer.member) return <EmptyState page title={t('SavedPage.signInTitle')} action={<ButtonLink to="/sign-in" variant="secondary">{t('signIn')}</ButtonLink>} />;
  const byId = new Map((feed ?? []).map((f) => [f.post.id, f]));
  const items = (ids ?? []).map((id) => byId.get(id)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  return (
    <div>
      <PageHeader eyebrow={t('SavedPage.eyebrow')} title={t('SavedPage.title')}>{adminStore.isModuleOn('saved_everything') ? t('SavedPage.introAll') : t('SavedPage.intro')}</PageHeader>
      {/* Saved members sit beside saved posts (Joey, 2026-11-16: "it needs to show up in the saved panel too"). */}
      {savedMembers.members.length > 0 && (
        <section aria-labelledby="saved-members" className="mb-8 rounded-xl border border-line bg-surface p-5">
          <h2 id="saved-members" className="label-caps mb-4 text-muted">{t('SavedPage.savedMembers')} <span className="tabular-nums">({savedMembers.members.length})</span></h2>
          {/* As the Members page's cards (Joey, 2026-11-29: "Members to appear as cards everywhere"). */}
          <MemberCardGrid testId="saved-member-cards" rowsClassName="flex flex-col gap-3"
            items={savedMembers.members.map((m) => ({ id: m.id, member: m, row: <li><SavedMemberRows members={[m]} size="row" /></li> }))} />
        </section>
      )}
      {/* Projects, casting calls and jobs saved elsewhere (switch saved_everything). */}
      <SavedMore />
      <section aria-labelledby="saved-posts">
        <h2 id="saved-posts" className="label-caps mb-3 text-muted">{t('SavedPage.savedPosts')}</h2>
        {isLoading || !feed ? <Skeleton className="h-40" /> : items.length === 0
          ? <EmptyState title={t('SavedPage.noneTitle')}>{t('SavedPage.noneBody')}</EmptyState>
          : <ul className="flex flex-col gap-4">{items.map((item, i) => <li key={item.post.id}><Reveal index={i}><PostCard item={item} /></Reveal></li>)}</ul>}
      </section>
    </div>
  );
}
