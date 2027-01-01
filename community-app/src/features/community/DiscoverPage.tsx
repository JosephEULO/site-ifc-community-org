import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { getEvents, getFeed, getProjects, getSpaces, isModuleOn, reactionCount } from '@/core/api';
import { listCastingCalls } from '@/core/collab';
import { DISCOVERY_MAX_SHOWN, getDiscoverySettings, membersNear, saveDiscoverySettings, type DiscoverySection } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { eventDate } from '@/core/format';
import type { MockStill, ReactionKey } from '@/core/types';
import { AiBadge, showsAiTag, Avatar, Button, ButtonLink, Card, DateTile, ErrorList, inputClass, PageHeader, RoleLine, Skeleton, Still, Switch } from '@/design-system';
import { listingStill } from '../collab/shared';
import { AdminDialog } from '../admin/AdminDialog';
import { OnlineDot } from './OnlinePresence';
import { Trans, useT } from '@/core/i18n';
import { discoverySectionTitle } from './labels';
import { CrewDiscoverRows } from '../crews/CrewDiscoverRows';

type FeedItem = Awaited<ReturnType<typeof getFeed>>[number];

const tile = 'block h-full border border-line bg-surface p-4 transition hover:border-tungsten/60';
/** A tile with a picture on top (Joey, 2026-11-13: calls, top posts and new Spaces all show an image). */
const pictureTile = 'flex h-full flex-col overflow-hidden border border-line bg-surface transition hover:border-tungsten/60';

function Welcome() {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const steps = viewer.member
    ? [{ to: `/members/${viewer.member.handle}`, key: 'finishProfile' }, { to: '/spaces', key: 'joinSpace' }, { to: '/events', key: 'comeToEvent' }]
    : [{ to: '/join', key: 'joinFree' }, { to: '/spaces', key: 'lookAround' }, { to: '/events', key: 'seeEvents' }];
  return <ul className="grid gap-3 sm:grid-cols-3">{steps.map((s) => <li key={s.to}><Link to={s.to} className={tile}><span className="font-medium">{t(`Welcome.${s.key}`)}</span><span className="mt-1 block text-sm text-muted">{t(`Welcome.${s.key}Body`)}</span></Link></li>)}</ul>;
}

function Events() {
  const { t } = useT('community');
  const { data } = useQuery({ queryKey: ['events'], queryFn: getEvents });
  const upcoming = (data ?? []).filter((e) => Date.parse(e.startsAt) > Date.now() && e.status !== 'cancelled').sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 3);
  if (!data) return <Skeleton className="h-24" />;
  if (!upcoming.length) return <p className="text-sm text-muted">{t('DiscoverPage.noEvents')}</p>;
  // Event cards (Joey, 2026-11-28: "All Events in Discover show up as cards with images"): the event's picture, or the
  // Collective's dark stand-in when it has none, with the red date box on its corner and the whole title.
  if (isModuleOn('event_cards')) {
    return (
      <ul data-testid="discover-event-cards" className="grid gap-3 sm:grid-cols-3">
        {upcoming.map((e) => {
          const pic = e.banner?.src ? e.banner : e.image?.src ? e.image : undefined;
          return (
            <li key={e.id}>
              <Link to={`/events/${e.id}`} className="relative block h-full overflow-hidden border border-line bg-surface transition hover:border-tungsten/60">
                {pic ? <Still still={pic} decorative className="aspect-video" />
                  : <span aria-hidden className="block aspect-video bg-[radial-gradient(120%_90%_at_80%_15%,rgb(252_192_26/0.35),transparent_55%),linear-gradient(160deg,#2b2a33,#0e0e12_70%)]" />}
                <span className="absolute left-3 top-3 rtl:left-auto rtl:right-3"><DateTile iso={e.startsAt} size="md" eventId={e.id} /></span>
                <span className="block p-3">
                  <span className="block break-words font-medium">{e.title}</span>
                  <span className="block break-words text-sm text-muted">{eventDate(e.startsAt).full}{e.location ? ` · ${e.location}` : ''}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    );
  }
  return <ul className="grid gap-3 sm:grid-cols-3">{upcoming.map((e) => <li key={e.id}><Link to="/events" className={tile}><span className="label-caps text-tungsten">{eventDate(e.startsAt).full}</span><span className="mt-1 block font-medium">{e.title}</span><span className="block text-sm text-muted">{e.location}</span></Link></li>)}</ul>;
}

function Near() {
  const { t } = useT('community');
  const { viewer, account } = useViewer();
  const { data } = useQuery({ queryKey: ['near', account.id], queryFn: () => membersNear(viewer), enabled: Boolean(viewer.member) });
  if (!viewer.member) return <p className="text-sm text-muted"><Trans t={t} i18nKey="DiscoverPage.nearSignedOut" components={{ a: <Link to="/join" className="text-tungsten hover:underline" /> }} /></p>;
  if (!viewer.member.location) return <p className="text-sm text-muted">{t('DiscoverPage.nearNoCity')}</p>;
  if (!data) return <Skeleton className="h-20" />;
  if (!data.length) return <p className="text-sm text-muted">{t('DiscoverPage.nearNoOne', { city: viewer.member.location.split(',')[0] })}</p>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {data.map((m) => (
        <li key={m.id}>
          <Link to={`/members/${m.handle}`} className="flex h-full items-center gap-3 border border-line p-3 transition hover:border-tungsten/60">
            <span className="relative shrink-0"><Avatar member={m} size="lg" onlineDot={false} /><OnlineDot memberId={m.id} /></span>
            <span className="min-w-0">
              <span className="block break-words font-medium">{m.displayName}</span>
              <RoleLine roles={m.roles} size="sm" linked={false} />
              {m.location && <span className="block break-words text-xs text-muted">{m.location}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Calls() {
  const { t } = useT('community');
  const { viewer, account } = useViewer();
  const { data } = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  // With the Casting module off, no casting calls show here (code check M2).
  const castingOn = isModuleOn('casting');
  const { data: casting } = useQuery({ queryKey: ['casting', account.id, 'discover'], queryFn: () => (castingOn ? listCastingCalls(viewer) : Promise.resolve([])) });
  if (!data || !casting) return <Skeleton className="h-24" />;
  const projects = (data ?? []).filter((p) => p.status !== 'closed' && p.lookingFor.length);
  const items: { key: string; to: string; still: MockStill; eyebrow: string; title: string; body: string }[] = [
    ...casting.map((c) => {
      const project = data.find((p) => p.id === c.projectId);
      return { key: `c-${c.id}`, to: `/casting/${c.id}`, still: listingStill(c.id, t('DiscoverPage.castingCallAlt', { role: c.roleName }), project?.still), eyebrow: t('DiscoverPage.castingCall'), title: c.roleName, body: [c.title, c.paid ? c.pay : t('DiscoverPage.unpaid')].join(' · ') };
    }),
    ...projects.map((p) => ({ key: `p-${p.id}`, to: `/${p.kind === 'Challenge' ? 'challenges' : 'projects'}/${p.id}`, still: p.still, eyebrow: p.kind === 'Challenge' ? t('DiscoverPage.challenge') : t('DiscoverPage.project'), title: p.title, body: t('DiscoverPage.lookingFor', { roles: p.lookingFor.join(', ') }) })),
  ].slice(0, 3);
  if (!items.length) return <p className="text-sm text-muted">{t('DiscoverPage.noCalls')}</p>;
  return (
    <div>
      <ul className="grid gap-3 sm:grid-cols-3">
        {items.map((i) => (
          <li key={i.key}>
            <Link to={i.to} className={pictureTile}>
              <Still still={i.still} className="h-28" />
              <span className="flex-1 p-4"><span className="label-caps text-tungsten">{i.eyebrow}</span><span className="mt-1 block font-medium">{i.title}</span><span className="mt-1 block text-sm text-muted">{i.body}</span></span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-4 text-sm">{castingOn && <Link to="/casting" className="text-tungsten hover:underline">{t('DiscoverPage.allCasting')}</Link>}<Link to="/talent" className="text-tungsten hover:underline">{t('DiscoverPage.browseTalent')}</Link></div>
    </div>
  );
}

/** The picture a post shows on Discover: its own image or video still, or the author's picture. */
function postStill(i: FeedItem, pictureOf: (name: string) => string): MockStill {
  const m = i.post.media;
  if (m && (m.kind === 'image' || m.kind === 'video' || m.kind === 'project')) return m.still;
  if (m?.kind === 'images' && m.items[0]) return m.items[0].still;
  return { ...i.author.avatar, alt: pictureOf(i.author.displayName) };
}

function Posts() {
  const { t } = useT('community');
  const { viewer, account } = useViewer();
  const { data } = useQuery({ queryKey: ['feed', 'all', account.id], queryFn: () => getFeed(viewer) });
  if (!data) return <Skeleton className="h-24" />;
  const keys: ReactionKey[] = ['applause', 'insight', 'heart'];
  const score = (i: (typeof data)[number]) => keys.reduce((n, k) => n + reactionCount(i.post, k), 0) + i.post.comments.length;
  const week = Date.now() - 7 * 86_400_000;
  const recent = data.filter((i) => Date.parse(i.post.createdAt) > week);
  const top = (recent.length >= 3 ? recent : data).slice().sort((a, b) => score(b) - score(a)).slice(0, 3);
  return (
    <ul className="grid gap-3 sm:grid-cols-3">
      {top.map((i) => (
        <li key={i.post.id}>
          <Link to={`/posts/${i.post.id}`} className={pictureTile}>
            <Still still={postStill(i, (name) => t('DiscoverPage.authorPicture', { name }))} className="h-32" />
            <span className="flex-1 p-4"><span className="text-sm font-medium">{i.author.displayName}{showsAiTag(i.author) && <AiBadge />}</span><span className="mt-1 line-clamp-3 block text-sm text-text/85">{i.post.title ?? i.post.body.replace(/[*_#>`[\]()]/g, '')}</span></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Spaces() {
  const { viewer, account } = useViewer();
  const { data } = useQuery({ queryKey: ['spaces', account.id], queryFn: () => getSpaces(viewer) });
  if (!data) return <Skeleton className="h-20" />;
  const shown = data.filter((s) => s.slug !== 'lab' && s.slug !== 'lounge').slice(-3).reverse();
  return (
    <ul className="grid gap-3 sm:grid-cols-3">
      {shown.map((s) => (
        <li key={s.id}>
          <Link to={`/spaces/${s.slug}`} className={pictureTile}>
            <Still still={s.cover} className="h-28" />
            <span className="flex-1 p-4"><span className="font-medium">{s.name}</span><span className="mt-1 block text-sm text-muted">{s.tagline}</span></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const BODIES: Record<DiscoverySection['id'], () => React.ReactElement> = { welcome: Welcome, events: Events, near: Near, calls: Calls, posts: Posts, spaces: Spaces };

function DiscoveryEditor({ sections, onClose }: { sections: DiscoverySection[]; onClose: () => void }) {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [list, setList] = useState(sections);
  const [errors, setErrors] = useState<string[]>([]);
  const save = useMutation({ mutationFn: () => saveDiscoverySettings(viewer, list), onSuccess: (r) => { if (!r.ok) return setErrors(r.errors); void qc.invalidateQueries({ queryKey: ['discovery'] }); onClose(); } });
  const move = (i: number, d: -1 | 1) => setList((l) => { const n = [...l]; [n[i], n[i + d]] = [n[i + d]!, n[i]!]; return n; });
  return (
    <AdminDialog title={t('DiscoveryEditor.title')} description={t('DiscoveryEditor.description', { max: DISCOVERY_MAX_SHOWN })} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {errors.length > 0 && <ErrorList errors={errors} />}
        <ol className="flex flex-col gap-2">
          {list.map((s, i) => (
            <li key={s.id} className="flex items-center gap-2 border border-line p-2">
              <label className="min-w-0 flex-1"><span className="sr-only">{t('DiscoveryEditor.sectionTitle', { n: i + 1 })}</span><input value={s.title} maxLength={60} onChange={(e) => setList((l) => l.map((x) => (x.id === s.id ? { ...x, title: e.target.value } : x)))} className={inputClass} /></label>
              <Switch label={t('DiscoveryEditor.show', { title: s.title })} checked={!s.hidden} onChange={(on) => setList((l) => l.map((x) => (x.id === s.id ? { ...x, hidden: !on } : x)))} />
              <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="px-2 text-muted enabled:hover:text-text disabled:opacity-30" aria-label={t('DiscoveryEditor.moveUp', { title: s.title })}>▲</button>
              <button type="button" disabled={i === list.length - 1} onClick={() => move(i, 1)} className="px-2 text-muted enabled:hover:text-text disabled:opacity-30" aria-label={t('DiscoveryEditor.moveDown', { title: s.title })}>▼</button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={save.isPending}>{t('DiscoveryEditor.save')}</Button></div>
      </form>
    </AdminDialog>
  );
}

/** Discover (milestone 8): a starting page of what's on, who's near and what's open. The Super Admin arranges it. */
export function DiscoverPage() {
  const { t } = useT('community');
  const { viewer } = useViewer();
  const { data } = useQuery({ queryKey: ['discovery'], queryFn: getDiscoverySettings });
  const [editing, setEditing] = useState(false);
  return (
    <div>
      <PageHeader eyebrow={t('DiscoverPage.eyebrow')} title={t('DiscoverPage.title')} actions={isSuperAdmin(viewer) ? <Button type="button" variant="secondary" onClick={() => setEditing(true)}>{t('DiscoverPage.changeSections')}</Button> : !viewer.member ? <ButtonLink to="/join">{t('Welcome.joinFree')}</ButtonLink> : undefined}>
        {t('DiscoverPage.intro')}
      </PageHeader>
      {!data ? <Skeleton className="h-60" /> : (
        <div className="flex flex-col gap-8">
          {data.filter((s) => !s.hidden).map((s) => {
            const Body = BODIES[s.id];
            return Body ? <section key={s.id} aria-labelledby={`discover-${s.id}`}><Card className="p-5"><h2 id={`discover-${s.id}`} className="mb-4 font-display text-2xl">{discoverySectionTitle(s)}</h2><Body /></Card></section> : null;
          })}
          {/* Independent Crews (Dec 2, 2026): "Crews near you" and "Crews looking for you", each hidden when empty. */}
          <CrewDiscoverRows />
        </div>
      )}
      {editing && data && <DiscoveryEditor sections={data} onClose={() => setEditing(false)} />}
    </div>
  );
}
