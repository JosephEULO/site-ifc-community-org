/**
 * Chapters (Joey, Nov 18: "Build it", "Add Chicago too"): the list of chapters and each chapter's page. A chapter
 * page gathers what already exists: its Space, that Space's upcoming events, its members and its Chapter
 * Coordinators. Rough Cuts and Film Challenges are on the festival site; a chapter only links there.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { getMembersByIds, getSpaces, isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import {
  FESTIVAL_SITE_URL, canEditChapterPage, canJoinChapter, canManageChapters, canSeeChapters, chapterPreviewPath, chapterSiteUrl, draftOf, getChapter,
  ancestorsOf, chapterTree, hubChildren, joinChapter, leaveChapter, listChapters, saveChapter, setChapterCover, type Chapter, type ChapterDetail, type ChapterNode,
} from '@/core/chapters';
import { getEventDirectory } from '@/core/eventsDir';
import { fmtDateTime, fmtNumber, useT } from '@/core/i18n';
import type { Member } from '@/core/types';
import { Avatar, Button, ButtonLink, Card, EmptyState, ErrorList, Icon, PageHeader, Skeleton, Still } from '@/design-system';
import { AdminDialog, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { PictureEditButton } from '@/features/media/PictureEditor';
import { GuestJoinLink, useChapterSite } from './ChapterSite';
import { ChapterInvites } from './ChapterAccess';
import { useChaptersKey } from './useChaptersKey';
import { countryName } from '@/core/location';

export { useChaptersKey };

/** "Chapters is off: only you see this." for the Super Admin while the module is off. */
function OffNote() {
  const { t } = useT('chapters');
  return (
    <div role="note" className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
      <Icon name="lock" className="size-4 text-tungsten" />
      <span className="min-w-0 flex-1 break-words">{t('off')}</span>
      <ButtonLink to="/admin?tab=modules" variant="secondary" className="px-3 py-1.5 text-xs">{t('turnOn')}</ButtonLink>
    </div>
  );
}

/**
 * Join or leave a chapter. Guests go to the public site's sign-up (Joey, Nov 20); closed chapters can't be joined yet;
 * members from elsewhere visit unless invited (Joey, Nov 20: "Only filmmakers from that chapter area can participate").
 */
export function JoinButton({ chapter, onChanged }: { chapter: Pick<Chapter, 'id' | 'slug' | 'name' | 'joined' | 'isOpen' | 'takesPart'>; onChanged: () => void }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  if (!chapter.isOpen) return null;
  if (!viewer.member) return <GuestJoinLink slug={chapter.slug} />;
  if (!chapter.takesPart && !chapter.joined) return <p className="text-xs text-muted">{t('areaOnly')}</p>;
  if (!chapter.joined && !canJoinChapter(viewer, chapter, isModuleOn('chapters'))) return null;
  const toggle = async () => {
    setBusy(true);
    setErrors([]);
    const r = chapter.joined ? await leaveChapter(viewer, chapter.id) : await joinChapter(viewer, chapter.id);
    setBusy(false);
    if (!r.ok) setErrors(r.errors); else onChanged();
  };
  return (
    <div className="flex flex-col gap-2">
      <Button type="button" variant={chapter.joined ? 'secondary' : 'primary'} className="px-3 py-2" disabled={busy} aria-pressed={chapter.joined}
        aria-label={chapter.joined ? t('leaveLabel', { name: chapter.name }) : t('joinLabel', { name: chapter.name })} onClick={() => void toggle()}>
        {chapter.joined ? t('joined') : t('join')}
      </Button>
      {errors.length > 0 && <ErrorList errors={errors} />}
    </div>
  );
}

/** "Open · 12 members · 3 local chapters": the line under a chapter in a hub's list. */
function chapterLine(t: (k: string, o?: Record<string, unknown>) => string, c: Chapter, below: number) {
  return [c.area, c.isOpen ? t('openTag') : t('closedTag'), t('memberCount', { count: c.memberCount, n: fmtNumber(c.memberCount) }),
    below > 0 ? t('localCount', { count: below, n: fmtNumber(below) }) : ''].filter(Boolean).join(' · ');
}

/**
 * The chapters directly under one (Chapter hubs, owner Dec 13: United Kingdom > London > East London): name, area, open or
 * closed, members, how many chapters are under each, and a link, so people can drill down. Only chapters the reader sees.
 */
export function LocalChapters({ hub, locals, all }: { hub: Pick<Chapter, 'name'>; locals: Chapter[]; all: readonly Chapter[] }) {
  const { t } = useT('chapters');
  if (!locals.length) return null;
  return (
    <ul className="grid gap-3 sm:grid-cols-2" aria-label={t('hubLabel', { name: hub.name })}>
      {locals.map((c) => (
        <li key={c.id} className="min-w-0 border border-line px-3 py-2">
          <Link to={`/chapters/${c.slug}`} className="block break-words font-medium hover:underline">{c.name}</Link>
          <span className="block break-words text-xs text-muted">{chapterLine(t, c, hubChildren(all, c.id).length)}</span>
        </li>
      ))}
    </ul>
  );
}

/** "Part of London › United Kingdom", nearest first, each a link. */
export function PartOfTrail({ trail }: { trail: Pick<Chapter, 'id' | 'name' | 'slug'>[] }) {
  const { t } = useT('chapters');
  if (!trail.length) return null;
  return (
    <nav aria-label={t('partOfNav')} className="mt-1 text-sm break-words">
      {t('partOfLead')}{' '}
      {trail.map((c, i) => (
        <Fragment key={c.id}>
          {i > 0 && <span aria-hidden="true" className="text-muted"> › </span>}
          <Link to={`/chapters/${c.slug}`} className="text-tungsten hover:underline">{c.name}</Link>
        </Fragment>
      ))}
    </nav>
  );
}

/** Wider than a phone (Tailwind's sm). Without matchMedia (tests, old browsers), wide. */
function useWide() {
  const query = '(min-width: 640px)';
  const [wide, setWide] = useState(() => typeof window === 'undefined' || !window.matchMedia || window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const m = window.matchMedia(query);
    const on = () => setWide(m.matches);
    m.addEventListener?.('change', on);
    return () => m.removeEventListener?.('change', on);
  }, []);
  return wide;
}

/**
 * A branch of the directory's tree inside a top-level chapter's card. The second level always shows; on phones the third
 * and fourth fold into "3 more local chapters" (owner, Dec 13).
 */
function ChapterBranch({ hub, nodes, level }: { hub: Pick<Chapter, 'name'>; nodes: ChapterNode[]; level: number }) {
  const { t } = useT('chapters');
  const wide = useWide();
  if (!nodes.length) return null;
  const list = (
    <ul className="flex flex-col gap-2" aria-label={t('hubLabel', { name: hub.name })}>
      {nodes.map(({ chapter: c, children }) => (
        <li key={c.id} className="min-w-0 border-l-2 border-line pl-3">
          <Link to={`/chapters/${c.slug}`} className="block break-words text-sm font-medium hover:underline">{c.name}</Link>
          <span className="block break-words text-xs text-muted">{chapterLine(t, c, children.length)}</span>
          {children.length > 0 && <div className="mt-2"><ChapterBranch hub={c} nodes={children} level={level + 1} /></div>}
        </li>
      ))}
    </ul>
  );
  if (level < 3) return list;
  return (
    <details open={wide} className="group">
      <summary className="cursor-pointer text-xs text-muted hover:text-text">{t('moreLocal', { count: nodes.length, n: fmtNumber(nodes.length) })}</summary>
      <div className="mt-2">{list}</div>
    </details>
  );
}

export function ChaptersPage() {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const qc = useQueryClient();
  const on = isModuleOn('chapters');
  const hubsOn = isModuleOn('chapter_hubs');
  const { data, isLoading } = useQuery({ queryKey: ['chapters', 'list', ...key], queryFn: () => listChapters(viewer) });
  if (!canSeeChapters(viewer, on)) return <EmptyState page title={t('unavailable')}>{t('unavailableBody')}</EmptyState>;
  // The tree sits inside each top-level chapter's card while Chapter hubs is on; off, every chapter has its own card.
  const groups: ChapterNode[] = !data ? [] : hubsOn ? chapterTree(data) : data.map((chapter) => ({ chapter, children: [] }));
  return (
    <div>
      {!on && <OffNote />}
      <PageHeader eyebrow={t('eyebrow')} title={t('title')}>{t('intro')}</PageHeader>
      {isLoading || !data ? <Skeleton className="h-72" /> : data.length === 0 ? <EmptyState title={t('none')}>{t('noneBody')}</EmptyState> : (
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-label={t('listLabel')}>
          {groups.map(({ chapter: c, children }) => (
            <li key={c.id}>
              <Card className="flex h-full flex-col overflow-hidden">
                <Link to={`/chapters/${c.slug}`} className="block">
                  <Still still={c.cover} decorative className="h-36 w-full" shade={30} />
                </Link>
                <div className="flex flex-1 flex-col gap-2 p-5">
                  <h2 className="font-display text-2xl break-words"><Link to={`/chapters/${c.slug}`} className="hover:underline">{c.name}</Link></h2>
                  {c.area && <p className="text-sm text-muted break-words">{c.area}</p>}
                  {!c.isOpen && <p className="text-xs font-semibold uppercase tracking-[0.14em] text-tungsten">{t('closedTag')}</p>}
                  <p className="text-sm break-words">{c.description}</p>
                  {children.length > 0 && (
                    <div className="flex flex-col gap-2 pt-1">
                      <h3 className="label-caps text-muted">{t('hubTitle')}</h3>
                      <ChapterBranch hub={c} nodes={children} level={2} />
                    </div>
                  )}
                  <p className="mt-auto pt-2 text-xs text-muted">{t('memberCount', { count: c.memberCount, n: fmtNumber(c.memberCount) })}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <JoinButton chapter={c} onChanged={() => void qc.invalidateQueries({ queryKey: ['chapters'] })} />
                    <ButtonLink to={`/chapters/${c.slug}`} variant="ghost" className="px-3 py-2">{t('open')}</ButtonLink>
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MemberList({ ids, label, empty }: { ids: string[]; label: string; empty: string }) {
  const { data } = useQuery({ queryKey: ['chapters', 'members', ...ids], queryFn: () => getMembersByIds(ids), enabled: ids.length > 0 });
  if (!ids.length) return <p className="text-sm text-muted">{empty}</p>;
  if (!data) return <Skeleton className="h-16" />;
  return (
    <ul className="flex flex-col gap-3" aria-label={label}>
      {data.map((m: Member) => (
        <li key={m.id} className="flex min-w-0 items-center gap-3">
          <Avatar member={m} size="sm" to={`/members/${m.handle}`} />
          <div className="min-w-0">
            <Link to={`/members/${m.handle}`} className="block break-words text-sm font-medium hover:underline">{m.displayName}</Link>
            {m.location && <span className="block break-words text-xs text-muted">{m.location}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function UpcomingEvents({ chapter }: { chapter: ChapterDetail }) {
  const { t } = useT('chapters');
  const site = useChapterSite();
  const { viewer, account } = useViewer();
  const { data } = useQuery({ queryKey: ['event-directory', account.id], queryFn: () => getEventDirectory(viewer), enabled: Boolean(chapter.spaceId) });
  if (!chapter.spaceId) return <p className="text-sm text-muted">{t('noSpaceEvents')}</p>;
  if (!data) return <Skeleton className="h-24" />;
  const now = Date.now();
  const upcoming = data.filter((x) => x.event.spaceId === chapter.spaceId && Date.parse(x.event.endsAt ?? x.event.startsAt) >= now && x.event.status !== 'cancelled')
    .sort((a, b) => Date.parse(a.event.startsAt) - Date.parse(b.event.startsAt)).slice(0, 4);
  return (
    <div className="flex flex-col gap-3">
      {upcoming.length === 0 ? <p className="text-sm text-muted">{t('noEvents')}</p> : (
        <ul className="flex flex-col gap-3" aria-label={t('eventsLabel', { name: chapter.name })}>
          {upcoming.map(({ event: e }) => (
            <li key={e.id} className="min-w-0">
              <Link to={`/events/${e.id}`} className="block break-words font-medium hover:underline">{e.title}</Link>
              {/* In the chapter's own time zone, named, so London reads London time (Nov 20). */}
              <span className="block break-words text-xs text-muted">{fmtDateTime(e.startsAt, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: chapter.timeZone, timeZoneName: 'short' })} · {e.location}</span>
            </li>
          ))}
        </ul>
      )}
      <Link to={site.slug === chapter.slug ? '/events' : `/events?chapter=${chapter.slug}`} className="text-sm text-tungsten hover:underline">{t('allEvents', { name: chapter.name })}</Link>
    </div>
  );
}

function EditChapterDialog({ chapter, onClose, onSaved }: { chapter: ChapterDetail; onClose: () => void; onSaved: () => void }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const [description, setDescription] = useState(chapter.description);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <AdminDialog title={t('editTitle', { name: chapter.name })} description={t('editDescription')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const r = await saveChapter(viewer, chapter.id, { ...draftOf(chapter), description });
        setBusy(false);
        if (!r.ok) return setErrors(r.errors);
        onSaved();
        onClose();
      }}>
        <label className={labelClass}>{t('descriptionLabel')}
          <textarea className={`${inputClass} min-h-28`} value={description} maxLength={1000} onChange={(e) => setDescription(e.target.value)} />
        </label>
        {errors.length > 0 && <ErrorList errors={errors} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
          <Button type="submit" disabled={busy}>{t('save')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}

export function ChapterPage() {
  const { slug = '' } = useParams();
  return <ChapterView slug={slug} />;
}

/** A chapter's site opens on its own page: the one template every chapter uses (Nov 20). */
export function ChapterHome() {
  const { slug } = useChapterSite();
  return slug ? <ChapterView slug={slug} home /> : null;
}

function ChapterView({ slug, home = false }: { slug: string; /** The chapter's own site's home. */ home?: boolean }) {
  const { t } = useT('chapters');
  const { viewer } = useViewer();
  const key = useChaptersKey();
  const qc = useQueryClient();
  const on = isModuleOn('chapters');
  const [editing, setEditing] = useState(false);
  const { data: chapter, isLoading } = useQuery({ queryKey: ['chapters', 'one', slug, ...key], queryFn: () => getChapter(viewer, slug) });
  const { data: spaces } = useQuery({ queryKey: ['spaces', ...key], queryFn: () => getSpaces(viewer), enabled: Boolean(chapter?.spaceId) });
  // Chapter hubs: the list says which local chapters sit under this one, and which hub this one is part of.
  const hubsOn = isModuleOn('chapter_hubs');
  const { data: all } = useQuery({ queryKey: ['chapters', 'list', ...key], queryFn: () => listChapters(viewer), enabled: hubsOn && Boolean(chapter) });
  if (!canSeeChapters(viewer, on)) return <EmptyState page title={t('unavailable')}>{t('unavailableBody')}</EmptyState>;
  if (isLoading) return <Skeleton className="h-96" />;
  if (!chapter) return <EmptyState page title={t('notFound')} action={<ButtonLink to="/chapters" variant="secondary">{t('allChapters')}</ButtonLink>}>{t('notFoundBody')}</EmptyState>;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['chapters'] });
  const canEdit = canEditChapterPage(viewer, chapter, on);
  const space = spaces?.find((s) => s.id === chapter.spaceId);
  const locals = hubsOn && all ? hubChildren(all, chapter.id) : [];
  const trail = hubsOn && all ? ancestorsOf(all, chapter) : [];

  return (
    <div className="flex flex-col gap-6">
      {!on && <OffNote />}
      {!chapter.isOpen && <p role="note" className="rounded-[var(--radius-card)] border border-tungsten/40 px-4 py-3 text-sm">{t('closedNote')}</p>}
      <Still still={chapter.cover} className="h-44 w-full rounded-[var(--radius-card)] sm:h-64" shade={35} />
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="label-caps mb-2 text-tungsten"><Link to="/chapters" className="hover:underline">{home ? t('allChapters') : t('eyebrow')}</Link></p>
          <h1 className="font-display text-4xl break-words sm:text-5xl">{chapter.name}</h1>
          {chapter.area && <p className="mt-1 break-words text-muted">{chapter.area}</p>}
          <PartOfTrail trail={trail} />
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <JoinButton chapter={chapter} onChanged={refresh} />
          {canEdit && (
            <>
              <Button type="button" variant="secondary" className="px-3 py-2" onClick={() => setEditing(true)}>{t('edit')}</Button>
              <PictureEditButton slot="banner" trigger="button" label={t('changeCover')} ownerLabel={t('coverOwner', { name: chapter.name })}
                owner={{ kind: 'chapter', id: chapter.id }} current={chapter.cover}
                onSave={async (p) => { const r = await setChapterCover(viewer, chapter.id, p); if (r.ok) refresh(); return r; }} />
            </>
          )}
        </div>
      </div>
      {locals.length > 0 && (
        <Card as="section" aria-labelledby="chapter-locals" className="p-5">
          <h2 id="chapter-locals" className="font-display text-2xl">{t('hubTitle')}</h2>
          <div className="mt-3"><LocalChapters hub={chapter} locals={locals} all={all ?? []} /></div>
        </Card>
      )}
      {chapter.description && <p className="max-w-3xl whitespace-pre-line break-words">{chapter.description}</p>}
      <p className="text-sm text-muted">{t('memberCount', { count: chapter.memberCount, n: fmtNumber(chapter.memberCount) })}</p>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card as="section" aria-labelledby="chapter-events" className="p-5 lg:col-span-2">
          <h2 id="chapter-events" className="font-display text-2xl">{t('eventsTitle')}</h2>
          <div className="mt-3"><UpcomingEvents chapter={chapter} /></div>
        </Card>
        <Card as="section" aria-labelledby="chapter-coordinators" className="p-5">
          <h2 id="chapter-coordinators" className="font-display text-2xl">{t('coordinatorsTitle')}</h2>
          <div className="mt-3"><MemberList ids={chapter.coordinatorIds} label={t('coordinatorsTitle')} empty={t('noCoordinators')} /></div>
        </Card>
        <Card as="section" aria-labelledby="chapter-space" className="p-5">
          <h2 id="chapter-space" className="font-display text-2xl">{t('spaceTitle')}</h2>
          {space ? (
            <p className="mt-3 text-sm break-words">{t('spaceBody')} <Link to={`/spaces/${space.slug}`} className="text-tungsten hover:underline">{t('goToSpace', { name: space.name })}</Link></p>
          ) : <p className="mt-3 text-sm text-muted">{t('noSpace')}</p>}
        </Card>
        <Card as="section" aria-labelledby="chapter-members" className="p-5 lg:col-span-2">
          <h2 id="chapter-members" className="font-display text-2xl">{t('membersTitle')}</h2>
          <div className="mt-3">
            {viewer.member ? <MemberList ids={chapter.memberIds} label={t('membersTitle')} empty={t('noMembers')} /> : <p className="text-sm text-muted">{t('membersSignIn')}</p>}
          </div>
        </Card>
        <Card as="section" aria-labelledby="chapter-area" className="flex flex-col gap-3 p-5 lg:col-span-3">
          <h2 id="chapter-area" className="font-display text-2xl">{t('areaTitle')}</h2>
          <p className="text-sm break-words">
            {chapter.areas.length ? t('areaBody', { places: chapter.areas.map((a) => [a.city, a.region, countryName(a.countryCode)].filter(Boolean).join(', ')).join(' · ') }) : t('areaNone')}
          </p>
          {viewer.member && !chapter.takesPart && <p className="text-sm text-muted">{t('areaVisitor')}</p>}
          <ChapterInvites chapter={chapter} onChanged={refresh} />
        </Card>
        <Card as="section" aria-labelledby="chapter-festival" className="p-5 lg:col-span-3">
          <h2 id="chapter-festival" className="font-display text-2xl">{t('festivalTitle')}</h2>
          <p className="mt-2 text-sm break-words">{t('festivalBody')} <a href={FESTIVAL_SITE_URL} target="_blank" rel="noopener noreferrer" className="text-tungsten hover:underline">{t('festivalLink')}</a></p>
        </Card>
      </div>
      {canManageChapters(viewer) && (
        <p className="text-xs text-muted break-words">
          {t('adminHint')} <Link to="/admin?tab=chapters" className="text-tungsten hover:underline">{t('adminLink')}</Link>
          {!home && <> · <a href={chapterSiteUrl(chapter.slug)} className="text-tungsten hover:underline">{t('siteLink')}</a> · <a href={chapterPreviewPath(chapter.slug)} className="text-tungsten hover:underline">{t('previewLink')}</a></>}
        </p>
      )}
      {editing && <EditChapterDialog chapter={chapter} onClose={() => setEditing(false)} onSaved={refresh} />}
    </div>
  );
}
