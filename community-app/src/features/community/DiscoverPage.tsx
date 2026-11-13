import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { getEvents, getFeed, getProjects, getSpaces, reactionCount } from '@/core/api';
import { DISCOVERY_MAX_SHOWN, getDiscoverySettings, membersNear, saveDiscoverySettings, type DiscoverySection } from '@/core/community';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { eventDate } from '@/core/format';
import type { ReactionKey } from '@/core/types';
import { Avatar, Button, ButtonLink, Card, ErrorList, inputClass, PageHeader, Skeleton, Switch } from '@/design-system';
import { AdminDialog } from '../admin/AdminDialog';
import { OnlineDot } from './OnlinePresence';

const tile = 'block h-full border border-line bg-surface p-4 transition hover:border-tungsten/60';

function Welcome() {
  const { viewer } = useViewer();
  const steps = viewer.member
    ? [{ to: `/members/${viewer.member.handle}`, label: 'Finish your profile', body: 'Add your roles, a picture and your work.' }, { to: '/spaces', label: 'Join a Space', body: 'Writers, sound, producers and more.' }, { to: '/events', label: 'Come to an event', body: 'Workshops, screenings and meetups.' }]
    : [{ to: '/join', label: 'Join free', body: 'Community membership is free forever.' }, { to: '/spaces', label: 'Look around the Spaces', body: 'See what members talk about.' }, { to: '/events', label: 'See upcoming events', body: 'Workshops, screenings and meetups.' }];
  return <ul className="grid gap-3 sm:grid-cols-3">{steps.map((s) => <li key={s.to}><Link to={s.to} className={tile}><span className="font-medium">{s.label}</span><span className="mt-1 block text-sm text-muted">{s.body}</span></Link></li>)}</ul>;
}

function Events() {
  const { data } = useQuery({ queryKey: ['events'], queryFn: getEvents });
  const upcoming = (data ?? []).filter((e) => Date.parse(e.startsAt) > Date.now() && e.status !== 'cancelled').sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, 3);
  if (!data) return <Skeleton className="h-24" />;
  if (!upcoming.length) return <p className="text-sm text-muted">Nothing on the calendar yet.</p>;
  return <ul className="grid gap-3 sm:grid-cols-3">{upcoming.map((e) => <li key={e.id}><Link to="/events" className={tile}><span className="label-caps text-tungsten">{eventDate(e.startsAt).full}</span><span className="mt-1 block font-medium">{e.title}</span><span className="block text-sm text-muted">{e.location}</span></Link></li>)}</ul>;
}

function Near() {
  const { viewer, account } = useViewer();
  const { data } = useQuery({ queryKey: ['near', account.id], queryFn: () => membersNear(viewer), enabled: Boolean(viewer.member) });
  if (!viewer.member) return <p className="text-sm text-muted"><Link to="/join" className="text-tungsten hover:underline">Join</Link> to see members near you.</p>;
  if (!viewer.member.location) return <p className="text-sm text-muted">Add your city to your profile to see members near you. We only use the city you choose to show, never your device’s location.</p>;
  if (!data) return <Skeleton className="h-20" />;
  if (!data.length) return <p className="text-sm text-muted">No one else in {viewer.member.location.split(',')[0]} has joined yet.</p>;
  return (
    <ul className="flex flex-wrap gap-3">
      {data.map((m) => <li key={m.id}><Link to={`/members/${m.handle}`} className="flex items-center gap-2 border border-line px-3 py-2 text-sm hover:border-tungsten/60"><span className="relative"><Avatar member={m} size="sm" /><OnlineDot memberId={m.id} /></span>{m.displayName}</Link></li>)}
    </ul>
  );
}

function Calls() {
  const { data } = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  const open = (data ?? []).filter((p) => p.status !== 'closed' && p.lookingFor.length).slice(0, 3);
  if (!data) return <Skeleton className="h-24" />;
  if (!open.length) return <p className="text-sm text-muted">No open calls right now.</p>;
  return (
    <div>
      <ul className="grid gap-3 sm:grid-cols-3">{open.map((p) => <li key={p.id}><Link to="/projects" className={tile}><span className="font-medium">{p.title}</span><span className="mt-1 block text-sm text-muted">Looking for {p.lookingFor.join(', ')}</span></Link></li>)}</ul>
      <Link to="/talent" className="mt-3 inline-block text-sm text-tungsten hover:underline">Browse Actors & Crew</Link>
    </div>
  );
}

function Posts() {
  const { viewer, account } = useViewer();
  const { data } = useQuery({ queryKey: ['feed', 'all', account.id], queryFn: () => getFeed(viewer) });
  if (!data) return <Skeleton className="h-24" />;
  const keys: ReactionKey[] = ['applause', 'insight', 'heart'];
  const score = (i: (typeof data)[number]) => keys.reduce((n, k) => n + reactionCount(i.post, k), 0) + i.post.comments.length;
  const week = Date.now() - 7 * 86_400_000;
  const recent = data.filter((i) => Date.parse(i.post.createdAt) > week);
  const top = (recent.length >= 3 ? recent : data).slice().sort((a, b) => score(b) - score(a)).slice(0, 3);
  return <ul className="grid gap-3 sm:grid-cols-3">{top.map((i) => <li key={i.post.id}><Link to={`/posts/${i.post.id}`} className={tile}><span className="text-sm font-medium">{i.author.displayName}</span><span className="mt-1 line-clamp-3 block text-sm text-text/85">{i.post.title ?? i.post.body.replace(/[*_#>`[\]()]/g, '')}</span></Link></li>)}</ul>;
}

function Spaces() {
  const { viewer, account } = useViewer();
  const { data } = useQuery({ queryKey: ['spaces', account.id], queryFn: () => getSpaces(viewer) });
  if (!data) return <Skeleton className="h-20" />;
  const shown = data.filter((s) => s.slug !== 'lab' && s.slug !== 'lounge').slice(-3).reverse();
  return <ul className="grid gap-3 sm:grid-cols-3">{shown.map((s) => <li key={s.id}><Link to={`/spaces/${s.slug}`} className={tile}><span className="font-medium">{s.name}</span><span className="mt-1 block text-sm text-muted">{s.tagline}</span></Link></li>)}</ul>;
}

const BODIES: Record<DiscoverySection['id'], () => React.ReactElement> = { welcome: Welcome, events: Events, near: Near, calls: Calls, posts: Posts, spaces: Spaces };

function DiscoveryEditor({ sections, onClose }: { sections: DiscoverySection[]; onClose: () => void }) {
  const { viewer } = useViewer();
  const qc = useQueryClient();
  const [list, setList] = useState(sections);
  const [errors, setErrors] = useState<string[]>([]);
  const save = useMutation({ mutationFn: () => saveDiscoverySettings(viewer, list), onSuccess: (r) => { if (!r.ok) return setErrors(r.errors); void qc.invalidateQueries({ queryKey: ['discovery'] }); onClose(); } });
  const move = (i: number, d: -1 | 1) => setList((l) => { const n = [...l]; [n[i], n[i + d]] = [n[i + d]!, n[i]!]; return n; });
  return (
    <AdminDialog title="Discover sections" description={`Rename, reorder or hide sections. Up to ${DISCOVERY_MAX_SHOWN} show at once.`} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {errors.length > 0 && <ErrorList errors={errors} />}
        <ol className="flex flex-col gap-2">
          {list.map((s, i) => (
            <li key={s.id} className="flex items-center gap-2 border border-line p-2">
              <label className="flex-1"><span className="sr-only">Title of section {i + 1}</span><input value={s.title} maxLength={60} onChange={(e) => setList((l) => l.map((x) => (x.id === s.id ? { ...x, title: e.target.value } : x)))} className={inputClass} /></label>
              <Switch label={`Show ${s.title}`} checked={!s.hidden} onChange={(on) => setList((l) => l.map((x) => (x.id === s.id ? { ...x, hidden: !on } : x)))} />
              <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="px-2 text-muted enabled:hover:text-text disabled:opacity-30" aria-label={`Move ${s.title} up`}>▲</button>
              <button type="button" disabled={i === list.length - 1} onClick={() => move(i, 1)} className="px-2 text-muted enabled:hover:text-text disabled:opacity-30" aria-label={`Move ${s.title} down`}>▼</button>
            </li>
          ))}
        </ol>
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={save.isPending}>Save sections</Button></div>
      </form>
    </AdminDialog>
  );
}

/** Discover (milestone 8): a starting page of what's on, who's near and what's open. The Super Admin arranges it. */
export function DiscoverPage() {
  const { viewer } = useViewer();
  const { data } = useQuery({ queryKey: ['discovery'], queryFn: getDiscoverySettings });
  const [editing, setEditing] = useState(false);
  return (
    <div>
      <PageHeader eyebrow="Start here" title="Discover" actions={isSuperAdmin(viewer) ? <Button type="button" variant="secondary" onClick={() => setEditing(true)}>Change sections</Button> : !viewer.member ? <ButtonLink to="/join">Join free</ButtonLink> : undefined}>
        What’s coming up, who’s near you and who’s looking for actors and crew.
      </PageHeader>
      {!data ? <Skeleton className="h-60" /> : (
        <div className="flex flex-col gap-8">
          {data.filter((s) => !s.hidden).map((s) => {
            const Body = BODIES[s.id];
            return Body ? <section key={s.id} aria-labelledby={`discover-${s.id}`}><Card className="p-5"><h2 id={`discover-${s.id}`} className="mb-4 font-display text-2xl">{s.title}</h2><Body /></Card></section> : null;
          })}
        </div>
      )}
      {editing && data && <DiscoveryEditor sections={data} onClose={() => setEditing(false)} />}
    </div>
  );
}
