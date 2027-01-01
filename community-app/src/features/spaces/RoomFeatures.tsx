/**
 * Room features (Joey, Nov 29, 2026: "Can you do all of this", about the 8 features he previewed for Rooms). Each one has
 * its own per-Room switch in Admin > Modules > Per Room and starts off, so a Room looks as it does today until a Super
 * Admin turns a feature on for it. The tabs reuse what the community already has: the resource library, Rough Cuts, the
 * challenges, the job board and casting calls, Live, members' portfolios; Room Chat is a group chat of its own.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { spaceModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { useSession } from '@/core/auth/session';
import { listResources, type Resource } from '@/core/community';
import { listChallenges } from '@/core/challenges';
import { inDepartment, JOB_DEPARTMENTS, listCastingCalls, listJobs } from '@/core/collab';
import { canEditSpaceAbout, canModerate } from '@/core/permissions';
import { CASTING_DEPARTMENT, hideRoomChat, postRoomChat, ROOM_CHAT_LIMIT, roomChat, roomRoughCuts, roomShowcase, setRoomJobDepartments, setRoomWelcome, WELCOME_LIMIT } from '@/core/roomFeatures';
import type { Space } from '@/core/types';
import { fmtAgo, useT } from '@/core/i18n';
import { AiBadge, showsAiTag, Avatar, Button, ButtonLink, Card, EmptyState, ErrorList, fieldLabelClass, Icon, inputClass, Pill, RoleLine, Skeleton } from '@/design-system';
import { MemberCardGrid } from '@/features/studio/members/MemberCardGrid';
import { SpaceLive } from '../live/SpaceLive';
import { SpaceMeetings } from '../live/SpaceMeetings';
import { MemberChip, shortDate } from '../collab/shared';
import { useCollabLabels } from '../collab/labels';
import { PhaseBadge } from '../challenges/ChallengeParts';
import { reelsOf } from '../studio/profile/profileData';
import { EditResourceDialog, OpenButton, ResourceDialog, ResourceThumb } from '../community/ResourceParts';
import { resourceCategoryText } from '../community/labels';

/** The 8 Room features in tab order, with the tab each one adds (Pinned Welcome sits on Activity instead). */
export const ROOM_FEATURE_TABS = [
  { module: 'resources', tab: 'Resources' }, { module: 'rough_cuts', tab: 'RoughCuts' }, { module: 'challenges', tab: 'Challenges' },
  { module: 'casting_jobs', tab: 'Jobs' }, { module: 'live', tab: 'Live' }, { module: 'room_chat', tab: 'Chat' }, { module: 'showcase', tab: 'Showcase' },
] as const;
export type RoomFeatureTab = (typeof ROOM_FEATURE_TABS)[number]['tab'];

/** The tabs of the features switched on for this Room. */
export const roomFeatureTabs = (space: Space): RoomFeatureTab[] => ROOM_FEATURE_TABS.filter((f) => spaceModuleOn(space, f.module)).map((f) => f.tab);

/** Who looks after the Room: its moderators, community moderators and the Super Admin (the same people as its Admin tab). */
const looksAfter = (viewer: Parameters<typeof canEditSpaceAbout>[0], space: Space) => canEditSpaceAbout(viewer, space);

function useRefreshSpace() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: ['space'] }), qc.invalidateQueries({ queryKey: ['spaces'] })]);
}

function Head({ title, sub, action }: { title: string; sub: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-display text-3xl">{title}</h2>
        <p className="mt-1 text-sm text-muted">{sub}</p>
      </div>
      {action}
    </div>
  );
}

// Pinned Welcome ---------------------------------------------------------------------------------------------------------

/** The note the Room's moderators pin at the top of Activity. Nothing shows to members until one is written. */
export function RoomWelcome({ space }: { space: Space }) {
  const { t } = useT('spaces');
  const { viewer } = useViewer();
  const refresh = useRefreshSpace();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(space.welcomeBody ?? '');
  const [errors, setErrors] = useState<string[]>([]);
  const save = useMutation({
    mutationFn: () => setRoomWelcome(viewer, space.id, text),
    onSuccess: async (r) => { if (!r.ok) return setErrors(r.errors); setErrors([]); setEditing(false); await refresh(); },
  });
  if (!spaceModuleOn(space, 'welcome')) return null;
  const canEdit = looksAfter(viewer, space);
  const body = space.welcomeBody?.trim() ?? '';
  if (!body && !canEdit) return null;
  return (
    <Card className="border-tungsten/50 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Pill tone="tungsten"><Icon name="pin" className="size-3.5" />{t('RoomFeatures.welcome.pinned')}</Pill>
        {canEdit && !editing && <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => { setText(space.welcomeBody ?? ''); setEditing(true); }}>{body ? t('RoomFeatures.welcome.edit') : t('RoomFeatures.welcome.write')}</Button>}
      </div>
      {editing ? (
        <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          {errors.length > 0 && <ErrorList errors={errors} />}
          <label className={fieldLabelClass}>{t('RoomFeatures.welcome.label', { space: space.name })}
            <textarea value={text} rows={6} maxLength={WELCOME_LIMIT} onChange={(e) => setText(e.target.value)} className={`${inputClass} mt-1 normal-case tracking-normal`} />
          </label>
          <p className="text-xs text-muted">{t('RoomFeatures.welcome.hint', { n: WELCOME_LIMIT })}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => { setEditing(false); setErrors([]); }}>{t('common:cancel')}</Button>
            <Button type="submit" disabled={save.isPending}>{t('RoomFeatures.welcome.save')}</Button>
          </div>
        </form>
      ) : body ? (
        <p className="mt-3 whitespace-pre-line text-text/90">{body}</p>
      ) : (
        <p className="mt-3 text-sm text-muted">{t('RoomFeatures.welcome.empty')}</p>
      )}
    </Card>
  );
}

// Resources --------------------------------------------------------------------------------------------------------------

export function RoomResources({ space }: { space: Space }) {
  const { t } = useT('spaces');
  const { viewer, account } = useViewer();
  const { data, isLoading } = useQuery({ queryKey: ['resources', account.id], queryFn: () => listResources(viewer) });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Resource | null>(null);
  const team = canModerate(viewer);
  const mine = (data ?? []).filter((r) => r.spaceId === space.id && r.categoryId !== 'live-replays');
  return (
    <div className="flex flex-col gap-4">
      <Head title={t('RoomFeatures.resources.title')} sub={t('RoomFeatures.resources.sub')} action={team ? <Button type="button" onClick={() => setAdding(true)}>{t('RoomFeatures.resources.add')}</Button> : undefined} />
      {isLoading ? <Skeleton className="h-32" /> : mine.length === 0 ? (
        <EmptyState title={t('RoomFeatures.resources.emptyTitle')}>{team ? t('RoomFeatures.resources.emptyTeam') : t('RoomFeatures.resources.emptyMember')}</EmptyState>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {mine.map((r) => (
            <li key={r.id}>
              <Card className="flex h-full gap-4 p-4">
                <ResourceThumb resource={r} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="label-caps text-muted">{resourceCategoryText(r.categoryId)}</p>
                  <h3 className="font-display text-xl as-written">{r.title}</h3>
                  {r.description && <p className="text-sm text-text/85 as-written">{r.description}</p>}
                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
                    {r.versions[0] ? <OpenButton resource={r} version={r.versions[0]} /> : <span className="inline-flex items-center gap-1 text-xs text-muted"><Icon name="lock" className="size-3.5" />{t('RoomFeatures.resources.locked')}</span>}
                    {team && <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={() => setEditing(r)}>{t('common:edit')}<span className="sr-only"> {r.title}</span></Button>}
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {adding && <ResourceDialog spaceId={space.id} onClose={() => setAdding(false)} />}
      {editing && <EditResourceDialog resource={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

// Rough Cuts -------------------------------------------------------------------------------------------------------------

export function RoomRoughCuts({ space }: { space: Space }) {
  const { t } = useT('spaces');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['room-rough-cuts', space.id, account.id, version], queryFn: () => roomRoughCuts(viewer, space.id) });
  return (
    <div className="flex flex-col gap-4">
      <Head title={t('RoomFeatures.roughCuts.title')} sub={t('RoomFeatures.roughCuts.sub', { space: space.name })} action={viewer.member ? <ButtonLink to="/rough-cuts" variant="secondary">{t('RoomFeatures.roughCuts.share')}</ButtonLink> : undefined} />
      {isLoading ? <Skeleton className="h-32" /> : !data?.length ? (
        <EmptyState title={t('RoomFeatures.roughCuts.emptyTitle')}>{t('RoomFeatures.roughCuts.emptyBody')}</EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((f) => (
            <li key={f.id} className="relative flex flex-col gap-2 border border-line bg-surface p-4 transition focus-within:border-tungsten/60 hover:border-tungsten/60">
              <span className="flex items-center gap-2 text-tungsten"><Icon name="roughcuts" className="size-4" /><span className="label-caps">{t('RoomFeatures.roughCuts.badge')}</span></span>
              <Link to={`/rough-cuts/${f.id}`} className="font-display text-xl after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">{f.title}</Link>
              {f.logline && <p className="text-sm text-text/85">{f.logline}</p>}
              {f.feedbackWanted && <p className="text-xs text-muted">{t('RoomFeatures.roughCuts.feedbackOn', { what: f.feedbackWanted })}</p>}
              <span className="relative z-10 mt-auto pt-1"><MemberChip member={f.owner} /></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Challenges -------------------------------------------------------------------------------------------------------------

export function RoomChallenges({ space }: { space: Space }) {
  const { t } = useT('spaces');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['challenges', 'room', space.id, account.id, version], queryFn: () => listChallenges(viewer) });
  const mine = (data ?? []).filter((c) => c.spaceId === space.id);
  return (
    <div className="flex flex-col gap-4">
      <Head title={t('RoomFeatures.challenges.title')} sub={t('RoomFeatures.challenges.sub')} action={<ButtonLink to="/challenges" variant="secondary">{t('RoomFeatures.challenges.all')}</ButtonLink>} />
      {isLoading ? <Skeleton className="h-32" /> : mine.length === 0 ? (
        <EmptyState title={t('RoomFeatures.challenges.emptyTitle')}>{t('RoomFeatures.challenges.emptyBody')}</EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {mine.map((c) => (
            <li key={c.id} className="relative flex flex-wrap items-center gap-4 border border-line bg-surface p-4 transition focus-within:border-tungsten/60 hover:border-tungsten/60">
              <span className="min-w-0 flex-1">
                <Link to={`/challenges/${c.slug}`} className="block font-display text-xl after:absolute after:inset-0 after:content-[''] focus-visible:outline-none as-written">{c.title}</Link>
                <span className="block text-sm text-text/85 as-written">{c.summary}</span>
                <span className="block text-xs text-muted">{t('RoomFeatures.challenges.meta', { date: shortDate(c.deadlineAt), count: c.entryCount })}</span>
              </span>
              <PhaseBadge challenge={c} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Casting & Jobs ---------------------------------------------------------------------------------------------------------

export function RoomJobs({ space }: { space: Space }) {
  const { t } = useT('spaces');
  const labels = useCollabLabels();
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const departments = space.jobDepartments ?? [];
  const wantsCasting = departments.includes(CASTING_DEPARTMENT);
  const crew = departments.filter((d) => d !== CASTING_DEPARTMENT);
  const jobs = useQuery({ queryKey: ['jobs', 'room', space.id, account.id, version], queryFn: () => listJobs(viewer), enabled: crew.length > 0 });
  const calls = useQuery({ queryKey: ['casting', 'room', space.id, account.id, version], queryFn: () => listCastingCalls(viewer), enabled: wantsCasting });
  const shownJobs = (jobs.data ?? []).filter((j) => crew.some((d) => inDepartment(j.department, d)));
  const shownCalls = wantsCasting ? calls.data ?? [] : [];
  const loading = (crew.length > 0 && jobs.isLoading) || (wantsCasting && calls.isLoading);
  const canPick = looksAfter(viewer, space);
  return (
    <div className="flex flex-col gap-4">
      <Head title={t('RoomFeatures.jobs.title')} sub={departments.length ? t('RoomFeatures.jobs.sub', { list: departments.map((d) => (d === CASTING_DEPARTMENT ? t('RoomFeatures.jobs.casting') : labels.department(d))).join(', ') }) : t('RoomFeatures.jobs.subNone')} action={<ButtonLink to="/jobs" variant="secondary">{t('RoomFeatures.jobs.board')}</ButtonLink>} />
      {departments.length === 0 ? (
        <EmptyState title={t('RoomFeatures.jobs.pickTitle')}>{canPick ? t('RoomFeatures.jobs.pickTeam') : t('RoomFeatures.jobs.pickMember')}</EmptyState>
      ) : loading ? <Skeleton className="h-32" /> : shownJobs.length + shownCalls.length === 0 ? (
        <EmptyState title={t('RoomFeatures.jobs.emptyTitle')}>{t('RoomFeatures.jobs.emptyBody')}</EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {shownCalls.map((c) => (
            <li key={`c-${c.id}`} className="relative flex flex-wrap items-center gap-3 border border-line bg-surface p-4 transition focus-within:border-tungsten/60 hover:border-tungsten/60">
              <Icon name="casting" className="size-5 shrink-0 text-tungsten" />
              <span className="min-w-0 flex-1">
                <Link to={`/casting/${c.id}`} className="block font-display text-xl after:absolute after:inset-0 after:content-[''] focus-visible:outline-none as-written">{c.title}</Link>
                <span className="block text-xs text-muted">{[t('RoomFeatures.jobs.casting'), c.location, c.shootDates].filter(Boolean).join(' · ')}</span>
              </span>
              {c.applyBy && <span className="text-xs text-muted">{t('RoomFeatures.jobs.applyBy', { date: shortDate(c.applyBy) })}</span>}
            </li>
          ))}
          {shownJobs.map((j) => (
            <li key={`j-${j.id}`} className="relative flex flex-wrap items-center gap-3 border border-line bg-surface p-4 transition focus-within:border-tungsten/60 hover:border-tungsten/60">
              <Icon name="jobs" className="size-5 shrink-0 text-tungsten" />
              <span className="min-w-0 flex-1">
                <Link to={`/jobs/${j.id}`} className="block font-display text-xl after:absolute after:inset-0 after:content-[''] focus-visible:outline-none as-written">{j.title}</Link>
                <span className="block text-xs text-muted">{[labels.department(j.department), j.location, j.dates].filter(Boolean).join(' · ')}</span>
              </span>
              {j.applyBy && <span className="text-xs text-muted">{t('RoomFeatures.jobs.applyBy', { date: shortDate(j.applyBy) })}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** In the Room's Admin tab: which job departments (and casting calls) the Casting & Jobs tab shows. */
export function RoomJobDepartments({ space }: { space: Space }) {
  const { t } = useT('spaces');
  const labels = useCollabLabels();
  const { viewer } = useViewer();
  const refresh = useRefreshSpace();
  const [picked, setPicked] = useState<string[]>(space.jobDepartments ?? []);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () => setRoomJobDepartments(viewer, space.id, picked),
    onSuccess: async (r) => { if (!r.ok) return setErrors(r.errors); setErrors([]); setSaved(true); await refresh(); },
  });
  const options = [CASTING_DEPARTMENT, ...JOB_DEPARTMENTS];
  const toggle = (d: string) => { setSaved(false); setPicked((p) => (p.includes(d) ? p.filter((x) => x !== d) : [...p, d])); };
  return (
    <Card className="p-5">
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <fieldset>
          <legend className="font-display text-2xl">{t('RoomFeatures.jobs.pickHeading')}</legend>
          <p className="mt-1 text-sm text-muted">{t('RoomFeatures.jobs.pickHint')}</p>
          {errors.length > 0 && <ErrorList errors={errors} className="mt-3" />}
          <div className="mt-3 flex flex-wrap gap-2">
            {options.map((d) => (
              <label key={d} className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${picked.includes(d) ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line'}`}>
                <input type="checkbox" className="size-4 accent-[var(--color-tungsten)]" checked={picked.includes(d)} onChange={() => toggle(d)} />
                {d === CASTING_DEPARTMENT ? t('RoomFeatures.jobs.casting') : labels.department(d)}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
          {saved && <span role="status" className="text-sm text-muted">{t('RoomFeatures.jobs.saved')}</span>}
          <Button type="submit" disabled={save.isPending}>{t('RoomFeatures.jobs.save')}</Button>
        </div>
      </form>
    </Card>
  );
}

// Live -------------------------------------------------------------------------------------------------------------------

/** Live sessions and meetups in the Room, then its replays (Live replays filed under the Room). */
export function RoomLive({ space }: { space: Space }) {
  const { t } = useT('spaces');
  const { viewer, account } = useViewer();
  const { data } = useQuery({ queryKey: ['resources', account.id], queryFn: () => listResources(viewer), enabled: Boolean(viewer.member) });
  const replays = (data ?? []).filter((r) => r.spaceId === space.id && r.categoryId === 'live-replays');
  return (
    <div className="flex flex-col gap-4">
      <Head title={t('RoomFeatures.live.title')} sub={t('RoomFeatures.live.sub')} />
      <SpaceLive spaceId={space.id} spaceName={space.name} />
      <SpaceMeetings spaceId={space.id} spaceName={space.name} />
      <h3 className="font-display text-2xl">{t('RoomFeatures.live.replays')}</h3>
      {replays.length === 0 ? <p className="text-sm text-muted">{t('RoomFeatures.live.noReplays')}</p> : (
        <ul className="flex flex-col gap-3">
          {replays.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 border border-line bg-surface p-4">
              <Icon name="camera" className="size-5 shrink-0 text-tungsten" />
              <span className="min-w-0 flex-1 font-medium as-written">{r.title}</span>
              {r.versions[0] && <OpenButton resource={r} version={r.versions[0]} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Room Chat --------------------------------------------------------------------------------------------------------------

export function RoomChatPanel({ space }: { space: Space }) {
  const { t } = useT('spaces');
  const { viewer, account } = useViewer();
  const qc = useQueryClient();
  const key = ['room-chat', space.id, account.id];
  const { data, isLoading } = useQuery({ queryKey: key, queryFn: () => roomChat(viewer, space.id), refetchInterval: 15_000 });
  const [text, setText] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const send = useMutation({
    mutationFn: () => postRoomChat(viewer, space.id, text),
    onSuccess: (r) => { if (!r.ok) return setErrors(r.errors); setErrors([]); setText(''); void qc.invalidateQueries({ queryKey: key }); },
  });
  const hide = useMutation({
    mutationFn: (m: { id: string; hidden: boolean }) => hideRoomChat(viewer, space.id, m.id, m.hidden),
    onSuccess: () => void qc.invalidateQueries({ queryKey: key }),
  });
  if (isLoading) return <Skeleton className="h-64" />;
  if (!data) return <EmptyState title={t('RoomFeatures.chat.membersTitle')}>{t('RoomFeatures.chat.membersBody', { space: space.name })}</EmptyState>;
  return (
    <div className="flex flex-col gap-4">
      <Head title={t('RoomFeatures.chat.title')} sub={t('RoomFeatures.chat.sub', { space: space.name })} />
      <Card className="flex flex-col gap-4 p-4">
        {data.messages.length === 0 ? <p className="text-sm text-muted">{t('RoomFeatures.chat.empty')}</p> : (
          <ol className="flex max-h-[28rem] flex-col gap-3 overflow-y-auto" aria-label={t('RoomFeatures.chat.list', { space: space.name })}>
            {data.messages.map((m) => (
              <li key={m.id} className={`flex items-start gap-3 ${m.hidden ? 'opacity-60' : ''}`}>
                {m.author ? <Avatar member={m.author} size="sm" /> : <span aria-hidden className="size-8 shrink-0 rounded-[22%] border border-line" />}
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline gap-2 text-sm">
                    <span className="font-medium">{m.author?.displayName ?? t('RoomFeatures.chat.someone')}</span>
                    <span className="text-xs text-muted">{fmtAgo(m.createdAt)}</span>
                    {m.hidden && <span className="text-xs text-muted">{t('RoomFeatures.chat.hiddenNote')}</span>}
                  </span>
                  <span className="block whitespace-pre-line break-words text-text/90">{m.body}</span>
                </span>
                {data.canHide && (
                  <Button type="button" variant="ghost" className="px-2 py-1 text-xs" disabled={hide.isPending} onClick={() => hide.mutate({ id: m.id, hidden: !m.hidden })}>
                    {m.hidden ? t('RoomFeatures.chat.show') : t('RoomFeatures.chat.hide')}
                  </Button>
                )}
              </li>
            ))}
          </ol>
        )}
        {data.canPost ? (
          <form className="flex flex-col gap-2 border-t border-line pt-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.mutate(); }}>
            {errors.length > 0 && <ErrorList errors={errors} />}
            <div className="flex gap-2">
              <label className="min-w-0 flex-1"><span className="sr-only">{t('RoomFeatures.chat.label', { space: space.name })}</span>
                <input value={text} maxLength={ROOM_CHAT_LIMIT} onChange={(e) => setText(e.target.value)} placeholder={t('RoomFeatures.chat.placeholder', { space: space.name })} className={inputClass} />
              </label>
              <Button type="submit" disabled={send.isPending || !text.trim()}>{t('RoomFeatures.chat.send')}</Button>
            </div>
          </form>
        ) : <p className="border-t border-line pt-3 text-sm text-muted">{t('RoomFeatures.chat.joinToPost')}</p>}
      </Card>
    </div>
  );
}

// Showcase ---------------------------------------------------------------------------------------------------------------

export function RoomShowcase({ space }: { space: Space }) {
  const { t } = useT('spaces');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data: everyone, isLoading } = useQuery({ queryKey: ['room-showcase', space.id, account.id, version], queryFn: () => roomShowcase(viewer, space.id) });
  // Only members with a reel to show (code check L1): which portfolio sections are reels depends on their roles.
  const data = (everyone ?? []).filter((m) => reelsOf(m).length > 0);
  return (
    <div className="flex flex-col gap-4">
      <Head title={t('RoomFeatures.showcase.title')} sub={t('RoomFeatures.showcase.sub')} action={viewer.member ? <ButtonLink to="/settings#portfolio" variant="secondary">{t('RoomFeatures.showcase.add')}</ButtonLink> : undefined} />
      {isLoading ? <Skeleton className="h-32" /> : !data.length ? (
        <EmptyState title={t('RoomFeatures.showcase.emptyTitle')}>{t('RoomFeatures.showcase.emptyBody')}</EmptyState>
      ) : (
        // The Members page's cards (Joey, 2026-11-29: "Members to appear as cards everywhere"), each with its reel.
        <MemberCardGrid testId="room-showcase-cards" rowsClassName="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
          roleTo={(roleId) => `/spaces/${space.slug}?tab=members&role=${encodeURIComponent(roleId)}`}
          items={data.map((m) => {
            const reels = reelsOf(m);
            const first = reels[0]?.entry.values.title?.trim();
            const reel = <span className="flex items-center gap-2 text-sm text-text/85"><Icon name="play" className="size-4 text-tungsten" />{first || t('RoomFeatures.showcase.work')}</span>;
            const count = <span className="text-xs text-muted">{t('RoomFeatures.showcase.reels', { count: reels.length })}</span>;
            return {
              id: m.id, member: m, footer: <>{reel}{count}</>,
              row: (
                <li className="relative flex flex-col gap-3 border border-line bg-surface p-4 transition focus-within:border-tungsten/60 hover:border-tungsten/60">
                  <span className="flex items-center gap-3">
                    <Avatar member={m} size="row" />
                    <span className="min-w-0">
                      <Link to={`/members/${m.handle}`} className="block break-words font-medium after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">{m.displayName}{showsAiTag(m) && <AiBadge />}</Link>
                      <RoleLine roles={m.roles} size="sm" spaceSlug={space.slug} className="relative z-10 w-fit max-w-full" />
                    </span>
                  </span>
                  {reel}
                  {count}
                </li>
              ),
            };
          })} />
      )}
    </div>
  );
}

/** The panel for a Room feature tab. */
export function RoomFeaturePanel({ tab, space }: { tab: RoomFeatureTab; space: Space }) {
  switch (tab) {
    case 'Resources': return <RoomResources space={space} />;
    case 'RoughCuts': return <RoomRoughCuts space={space} />;
    case 'Challenges': return <RoomChallenges space={space} />;
    case 'Jobs': return <RoomJobs space={space} />;
    case 'Live': return <RoomLive space={space} />;
    case 'Chat': return <RoomChatPanel space={space} />;
    case 'Showcase': return <RoomShowcase space={space} />;
  }
}
