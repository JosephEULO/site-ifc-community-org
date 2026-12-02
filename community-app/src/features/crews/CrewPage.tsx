/**
 * Independent Crews (Joey, Dec 2, 2026): one crew's page. Tabs: Members (Joey's six role groups, each person as the
 * app's member card with their crew role and Co-lead or Guest badge), Group (the crew's private Room), Projects & credits
 * (linked projects and challenge entries with their awards; "Crews are separate from projects"), Calendar (14 days: each
 * member's free and busy days, and the shoot days the leads plan), Gear (each member's gear, signed out and back in), Crew
 * area (locations, resources and props) and Joining (the leads': requests, invites and open roles). People outside the
 * crew see its members and work, and can ask to join.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import type { Viewer } from '@/core/types';
import {
  AREA_KINDS, CREW_LIMITS, CREW_ROLE_GROUPS, addCrewAreaItem, addCrewGear, answerCrewRequest, changeCrewGear, editCrew, fourteenDays, getCrew, handOverCrew,
  inviteToCrew, linkCrewProject, myLinkableProjects, openRolesOf, removeCrewAreaItem, removeCrewMember, setCrewAvailability, setCrewMemberRole, setCrewShootDay,
  type AreaKind, type CrewDetail, type CrewGear, type CrewMember, type CrewRole, type CrewStanding, type OpenRole, type WorkMode,
} from '@/core/crews';
import { fmtDate, useT } from '@/core/i18n';
import type { WriteResult } from '@/core/profile/schema';
import { Button, ButtonLink, Card, EmptyState, ErrorList, Icon, Pill, Skeleton, TabList, panelId, tabId } from '@/design-system';
import { AdminDialog, inputClass, labelClass } from '@/features/admin/AdminDialog';
import { MemberCardGrid } from '@/features/studio/members/MemberCardGrid';
import {
  AskToJoinDialog, CrewsOffNote, Faces, MemberPicker, OpenRolesEditor, RoleChip, RoleSelect, SaveCrewButton, StandingSelect, StatusPill, WorkModeField,
  canSeeCrews, crewPlace, useCrewsKey, useCrewsRefresh,
} from './CrewParts';

type Tab = 'members' | 'group' | 'work' | 'calendar' | 'gear' | 'area' | 'joining';

/** Runs a write, shows its errors, and reloads the crew when it went through. */
function useWrite() {
  const refresh = useCrewsRefresh();
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<WriteResult<unknown>>): Promise<boolean> => {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    setErrors(r.ok ? [] : r.errors);
    if (r.ok) refresh();
    return r.ok;
  };
  return { errors, busy, run, setErrors };
}

export function CrewPage() {
  const { slug = '' } = useParams();
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const key = useCrewsKey();
  const { data: crew, isLoading } = useQuery({ queryKey: ['crews', 'one', slug, ...key], queryFn: () => getCrew(viewer, slug), enabled: canSeeCrews(viewer) });
  if (!viewer.member) return <EmptyState page title={t('signIn')} action={<ButtonLink to="/sign-in">{t('signInButton')}</ButtonLink>}>{t('signInBody')}</EmptyState>;
  if (!canSeeCrews(viewer)) return <EmptyState page title={t('unavailable')}>{t('unavailableBody')}</EmptyState>;
  if (isLoading) return <Skeleton className="h-96" />;
  if (!crew) return <EmptyState page title={t('notFound')} action={<ButtonLink to="/crews" variant="secondary">{t('allCrews')}</ButtonLink>}>{t('notFoundBody')}</EmptyState>;
  return <CrewView crew={crew} />;
}

function CrewView({ crew }: { crew: CrewDetail }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const v = crew.viewer;
  const inside = crew.gear !== undefined;
  const tabs: Tab[] = ['members', ...(inside ? ['group'] as Tab[] : []), 'work', ...(inside ? ['calendar', 'gear', 'area'] as Tab[] : []), ...(v.lead && crew.requests ? ['joining'] as Tab[] : [])];
  const [tab, setTab] = useState<Tab>('members');
  const current = tabs.includes(tab) ? tab : 'members';
  const [asking, setAsking] = useState(false);
  const [editing, setEditing] = useState(false);
  const { errors, run } = useWrite();
  const approved = crew.status === 'approved';
  const me = viewer.member?.id ?? '';

  return (
    <div className="flex flex-col gap-6">
      <CrewsOffNote />
      {crew.status === 'pending' && <p role="note" className="rounded-[var(--radius-card)] border border-tungsten/40 px-4 py-3 text-sm">{t('waitingNote')}</p>}
      {crew.status === 'declined' && <p role="note" className="rounded-[var(--radius-card)] border border-line px-4 py-3 text-sm break-words">{crew.decisionNote ? t('declinedNote', { note: crew.decisionNote }) : t('declinedPlain')}</p>}
      {crew.status === 'archived' && <p role="note" className="rounded-[var(--radius-card)] border border-line px-4 py-3 text-sm">{t('archivedNote')}</p>}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="label-caps mb-2 text-tungsten"><Link to="/crews" className="hover:underline">{t('eyebrow')}</Link></p>
          <div className="flex flex-wrap items-center gap-2"><h1 className="font-display text-4xl break-words sm:text-5xl">{crew.name}</h1><StatusPill crew={crew} /></div>
          {crew.tagline && <p className="mt-1 max-w-2xl break-words">{crew.tagline}</p>}
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            <span className="inline-flex items-center gap-1"><Icon name={crew.workMode === 'remote' ? 'globe' : 'pin'} className="size-4" />{crewPlace(t, crew)}</span>
            <span>{t('howWeWork')}: {t(`workMode.${crew.workMode}`)}</span>
          </p>
          {crew.nowWorkingOn && <p className="mt-1 text-sm break-words"><span className="text-muted">{t('nowWorkingOn')}:</span> {crew.nowWorkingOn}</p>}
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <SaveCrewButton crew={crew} />
          {approved && !v.member && !v.request && <Button type="button" className="px-3 py-2" onClick={() => setAsking(true)}>{t('askToJoin')}</Button>}
          {v.request && (
            <span className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted">{v.request.kind === 'join' ? t('requestWaiting', { role: t(`roles.${v.request.crewRole}`) }) : t('inviteWaiting', { role: t(`roles.${v.request.crewRole}`) })}</span>
              {v.request.kind === 'join'
                ? <Button type="button" variant="ghost" className="px-2 py-1" onClick={() => void run(() => answerCrewRequest(viewer, v.request!.id, 'withdrawn'))}>{t('withdraw')}</Button>
                : <>
                  <Button type="button" className="px-3 py-2" onClick={() => void run(() => answerCrewRequest(viewer, v.request!.id, 'accepted'))}>{t('invites.accept')}</Button>
                  <Button type="button" variant="ghost" className="px-2 py-1" onClick={() => void run(() => answerCrewRequest(viewer, v.request!.id, 'declined'))}>{t('invites.decline')}</Button>
                </>}
            </span>
          )}
          {v.lead && approved && <Button type="button" variant="secondary" className="px-3 py-2" onClick={() => setEditing(true)}>{t('edit')}</Button>}
          {v.member && !v.producer && approved && (
            <Button type="button" variant="ghost" className="px-2 py-2" onClick={() => { if (window.confirm(t('leaveConfirm', { name: crew.name }))) void run(() => removeCrewMember(viewer, crew.id, me)); }}>{t('leave')}</Button>
          )}
        </div>
      </div>
      {errors.length > 0 && <ErrorList errors={errors} />}
      {crew.about && <p className="max-w-3xl whitespace-pre-line break-words">{crew.about}</p>}
      <Faces crew={crew} />
      {crew.openRoles.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('lookingFor')}</span>
          {crew.openRoles.map((r) => <RoleChip key={r} role={r} remote={crew.remoteRoles.includes(r)} />)}
        </div>
      )}

      <TabList tabs={tabs} current={current} onChange={setTab} label={t('tabsLabel')} labelOf={(x) => t(`tabs.${x}`)} />
      <div role="tabpanel" id={panelId(current)} aria-labelledby={tabId(current)}>
        {current === 'members' && <MembersTab crew={crew} />}
        {current === 'group' && <GroupTab crew={crew} />}
        {current === 'work' && <WorkTab crew={crew} />}
        {current === 'calendar' && <CalendarTab crew={crew} />}
        {current === 'gear' && <GearTab crew={crew} />}
        {current === 'area' && <AreaTab crew={crew} />}
        {current === 'joining' && <JoiningTab crew={crew} />}
      </div>
      {asking && <AskToJoinDialog crew={crew} onClose={() => setAsking(false)} />}
      {editing && <EditCrewDialog crew={crew} onClose={() => setEditing(false)} />}
    </div>
  );
}

// Members --------------------------------------------------------------------------------------------------------------

function MembersTab({ crew }: { crew: CrewDetail }) {
  const { t } = useT('crews');
  const [managing, setManaging] = useState<CrewMember | null>(null);
  const v = crew.viewer;
  return (
    <div className="flex flex-col gap-8">
      {CREW_ROLE_GROUPS.map((g) => {
        const people = crew.members.filter((m) => g.roles.includes(m.crewRole)).sort((a, b) => g.roles.indexOf(a.crewRole) - g.roles.indexOf(b.crewRole));
        if (!people.length) return null;
        return (
          <section key={g.id} aria-labelledby={`crew-group-${g.id}`}>
            <h2 id={`crew-group-${g.id}`} className="mb-3 font-display text-2xl">{t(`groups.${g.id}`)}</h2>
            <MemberCardGrid testId={`crew-members-${g.id}`} items={people.map((m) => ({
              id: m.member.id, member: m.member,
              row: <li key={m.member.id} className="rounded-lg border border-line bg-surface p-3 text-sm"><Link to={`/members/${m.member.handle}`} className="font-medium hover:underline">{m.member.displayName}</Link><MemberLine m={m} /></li>,
              footer: (
                <div className="flex flex-col items-center gap-1.5 text-center">
                  <MemberLine m={m} />
                  {v.lead && m.crewRole !== 'producer' && (
                    <Button type="button" variant="ghost" className="px-2 py-1 text-xs" aria-label={t('manageLabel', { name: m.member.displayName })} onClick={() => setManaging(m)}>{t('manage')}</Button>
                  )}
                </div>
              ),
            }))} />
          </section>
        );
      })}
      {managing && <ManageMemberDialog crew={crew} m={managing} onClose={() => setManaging(null)} />}
    </div>
  );
}

/** A member's crew role, with their Co-lead or Guest badge. */
function MemberLine({ m }: { m: CrewMember }) {
  const { t } = useT('crews');
  return (
    <span className="flex flex-wrap items-center justify-center gap-1.5 text-xs">
      <span className="font-semibold text-tungsten">{t(`roles.${m.crewRole}`)}</span>
      {m.standing === 'co_lead' && <Pill tone="tungsten">{t('standing.co_lead')}</Pill>}
      {m.standing === 'guest' && <Pill>{m.guestFor ? t('guestForBadge', { what: m.guestFor }) : t('standing.guest')}</Pill>}
    </span>
  );
}

/** The leads' tools for one member: their role and standing, taking them out, and (the Producer) handing the crew over. */
/** Only the Producer (or the Super Admin) names or takes back a Co-lead, as the data service checks. */
const namesCoLeads = (crew: CrewDetail, viewer: Viewer) => crew.viewer.producer || isSuperAdmin(viewer);

function ManageMemberDialog({ crew, m, onClose }: { crew: CrewDetail; m: CrewMember; onClose: () => void }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const { errors, busy, run } = useWrite();
  const [crewRole, setCrewRole] = useState<CrewRole>(m.crewRole);
  const [standing, setStanding] = useState<CrewStanding>(m.standing);
  const [guestFor, setGuestFor] = useState(m.guestFor);
  const [oldRole, setOldRole] = useState<CrewRole>('director');
  return (
    <AdminDialog title={t('manageTitle', { name: m.member.displayName })} description={t('manageDescription')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        if (await run(() => setCrewMemberRole(viewer, crew.id, m.member.id, { crewRole, standing, guestFor }))) onClose();
      }}>
        <RoleSelect value={crewRole} onChange={setCrewRole} label={t('crewRole')} />
        {/* Co-leads are the Producer's to name or take back (Code check M1). */}
        {(namesCoLeads(crew, viewer) || m.standing !== 'co_lead') && (
          <StandingSelect value={standing} onChange={setStanding} label={t('standingLabel')} choices={namesCoLeads(crew, viewer) ? undefined : ['member', 'guest']} />
        )}
        {standing === 'guest' && <label className={labelClass}>{t('guestFor')}<input className={inputClass} value={guestFor} maxLength={CREW_LIMITS.guestFor} onChange={(e) => setGuestFor(e.target.value)} /></label>}
        {errors.length > 0 && <ErrorList errors={errors} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="danger" className="px-3 py-2" disabled={busy}
            onClick={async () => { if (window.confirm(t('removeConfirm', { name: m.member.displayName }))) { if (await run(() => removeCrewMember(viewer, crew.id, m.member.id))) onClose(); } }}>{t('removeMember')}</Button>
          <Button type="submit" disabled={busy}>{t('saveChanges')}</Button>
        </div>
      </form>
      {crew.viewer.producer && (
        <form className="mt-6 flex flex-col gap-3 border-t border-line pt-5" onSubmit={async (e) => {
          e.preventDefault();
          if (!window.confirm(t('handOverConfirm', { name: m.member.displayName }))) return;
          if (await run(() => handOverCrew(viewer, crew.id, m.member.id, oldRole))) onClose();
        }}>
          <h3 className="font-display text-xl">{t('handOver')}</h3>
          <p className="text-sm text-muted">{t('handOverBody', { name: m.member.displayName })}</p>
          <RoleSelect value={oldRole} onChange={setOldRole} label={t('yourNewRole')} />
          <div className="flex justify-end"><Button type="submit" variant="secondary" disabled={busy}>{t('handOverButton')}</Button></div>
        </form>
      )}
    </AdminDialog>
  );
}

// Group, work ------------------------------------------------------------------------------------------------------------

function GroupTab({ crew }: { crew: CrewDetail }) {
  const { t } = useT('crews');
  return (
    <Card className="p-5">
      <h2 className="font-display text-2xl">{t('group.title')}</h2>
      {crew.spaceSlug
        ? <p className="mt-2 text-sm break-words">{t('group.body')} <Link to={`/spaces/${crew.spaceSlug}`} className="text-tungsten hover:underline">{t('group.open', { name: crew.name })}</Link></p>
        : <p className="mt-2 text-sm text-muted">{t('group.none')}</p>}
    </Card>
  );
}

function WorkTab({ crew }: { crew: CrewDetail }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const key = useCrewsKey();
  const { errors, busy, run } = useWrite();
  const lead = crew.viewer.lead && crew.status === 'approved';
  const { data: mine = [] } = useQuery({ queryKey: ['crews', 'linkable', ...key], queryFn: () => myLinkableProjects(viewer), enabled: lead });
  const choices = mine.filter((p) => !crew.projects.some((x) => x.id === p.id));
  const [pick, setPick] = useState('');
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card as="section" aria-labelledby="crew-projects" className="flex flex-col gap-3 p-5">
        <h2 id="crew-projects" className="font-display text-2xl">{t('work.projects')}</h2>
        {crew.projects.length === 0 ? <p className="text-sm text-muted">{t('work.noProjects')}</p> : (
          <ul className="flex flex-col gap-2">
            {crew.projects.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2">
                <Link to={`/projects/${p.id}`} className="min-w-0 flex-1 break-words font-medium hover:underline">{p.title}</Link>
                {p.stage && <span className="text-xs text-muted">{p.stage}</span>}
                {lead && <Button type="button" variant="ghost" className="px-2 py-1 text-xs" aria-label={t('work.unlinkLabel', { title: p.title })} onClick={() => void run(() => linkCrewProject(viewer, crew.id, p.id, false))}>{t('work.unlink')}</Button>}
              </li>
            ))}
          </ul>
        )}
        {lead && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (pick) void run(() => linkCrewProject(viewer, crew.id, pick, true)).then((done) => done && setPick('')); }}>
            <label className={`${labelClass} min-w-0 flex-1`}>{t('work.link')}
              <select className={inputClass} value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">{t('work.pickProject')}</option>
                {choices.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
            </label>
            <Button type="submit" variant="secondary" className="px-3 py-2" disabled={busy || !pick}>{t('work.linkButton')}</Button>
          </form>
        )}
        <p className="text-xs text-muted">{t('work.separate')}</p>
      </Card>
      <Card as="section" aria-labelledby="crew-entries" className="flex flex-col gap-3 p-5">
        <h2 id="crew-entries" className="font-display text-2xl">{t('work.entries')}</h2>
        {crew.entries.length === 0 ? <p className="text-sm text-muted">{t('work.noEntries')}</p> : (
          <ul className="flex flex-col gap-2">
            {crew.entries.map((e) => (
              <li key={e.id} className="min-w-0">
                <span className="block break-words font-medium">{e.title}</span>
                <span className="block break-words text-xs text-muted">
                  <Link to={`/challenges/${e.challenge.slug}`} className="text-tungsten hover:underline">{e.challenge.title}</Link>
                  {e.award && <> · {e.placement ? t('work.placedAward', { n: e.placement, award: e.award }) : e.award}</>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {errors.length > 0 && <ErrorList errors={errors} />}
    </div>
  );
}

// Calendar ---------------------------------------------------------------------------------------------------------------

function CalendarTab({ crew }: { crew: CrewDetail }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const { errors, busy, run } = useWrite();
  const cal = crew.calendar!;
  const me = viewer.member?.id;
  const [notes, setNotes] = useState<Record<string, string>>({});
  const names = new Map(crew.members.map((m) => [m.member.id, m.member.displayName]));
  return (
    <Card as="section" aria-labelledby="crew-calendar" className="flex flex-col gap-3 p-5">
      <h2 id="crew-calendar" className="font-display text-2xl">{t('calendar.title')}</h2>
      <p className="text-sm text-muted">{crew.viewer.lead ? t('calendar.introLead') : t('calendar.intro')}</p>
      <ul className="flex flex-col divide-y divide-line" aria-label={t('calendar.title')}>
        {fourteenDays(cal.from).map((day) => {
          const marks = cal.days.filter((d) => d.day === day);
          const mine = marks.find((d) => d.profileId === me)?.status ?? null;
          const shoot = cal.shootDays.find((s) => s.day === day);
          const free = marks.filter((d) => d.status === 'free').map((d) => names.get(d.profileId)).filter(Boolean);
          const busyPeople = marks.filter((d) => d.status === 'busy').map((d) => names.get(d.profileId)).filter(Boolean);
          const label = fmtDate(`${day}T12:00:00Z`, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
          return (
            <li key={day} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
              <div className="min-w-0 sm:w-56">
                <span className="block font-medium">{label}</span>
                {shoot && <span className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-tungsten"><Icon name="clapper" className="size-3.5" />{shoot.note ? t('calendar.shootDayNote', { note: shoot.note }) : t('calendar.shootDay')}</span>}
              </div>
              <div className="min-w-0 flex-1 text-xs text-muted break-words">
                {free.length > 0 && <span className="block">{t('calendar.free', { names: free.join(', ') })}</span>}
                {busyPeople.length > 0 && <span className="block">{t('calendar.busy', { names: busyPeople.join(', ') })}</span>}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {crew.viewer.member && (
                  <div role="group" aria-label={t('calendar.myDay', { day: label })} className="flex gap-1">
                    {(['free', 'busy'] as const).map((s) => (
                      <button key={s} type="button" aria-pressed={mine === s} disabled={busy}
                        onClick={() => void run(() => setCrewAvailability(viewer, crew.id, day, mine === s ? null : s))}
                        className={`rounded-md border px-2 py-1 text-xs ${mine === s ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-text'}`}>{t(`calendar.${s}Button`)}</button>
                    ))}
                  </div>
                )}
                {crew.viewer.lead && (shoot ? (
                  <Button type="button" variant="ghost" className="px-2 py-1 text-xs" disabled={busy} onClick={() => void run(() => setCrewShootDay(viewer, crew.id, day, false))}>{t('calendar.removeShoot')}</Button>
                ) : (
                  <span className="flex items-center gap-1">
                    <input className="w-28 border border-line bg-surface-2 px-2 py-1 text-xs" aria-label={t('calendar.noteFor', { day: label })} value={notes[day] ?? ''} maxLength={CREW_LIMITS.guestFor}
                      onChange={(e) => setNotes({ ...notes, [day]: e.target.value })} />
                    <Button type="button" variant="ghost" className="px-2 py-1 text-xs" disabled={busy} onClick={() => void run(() => setCrewShootDay(viewer, crew.id, day, true, notes[day] ?? ''))}>{t('calendar.planShoot')}</Button>
                  </span>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      {errors.length > 0 && <ErrorList errors={errors} />}
    </Card>
  );
}

// Gear ---------------------------------------------------------------------------------------------------------------------

function GearItem({ crew, g }: { crew: CrewDetail; g: CrewGear }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const { errors, busy, run } = useWrite();
  const [signing, setSigning] = useState(false);
  const [outFor, setOutFor] = useState('');
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <span className="block break-words font-medium">{g.item}</span>
          {g.notes && <span className="block break-words text-xs text-muted">{g.notes}</span>}
          <span className="block text-xs text-muted">{t('gear.from', { name: g.owner?.displayName ?? t('someone') })}</span>
          <span className={`block text-xs ${g.outTo ? 'text-tungsten' : 'text-muted'}`}>
            {g.outTo ? t('gear.outTo', { name: g.outTo.displayName, what: g.outFor }) : t('gear.available')}
          </span>
        </div>
        <div className="flex flex-wrap gap-1">
          {!g.outTo && crew.viewer.member && !signing && <Button type="button" variant="secondary" className="px-2 py-1 text-xs" aria-label={t('gear.signOutLabel', { item: g.item })} onClick={() => setSigning(true)}>{t('gear.signOut')}</Button>}
          {g.canSignIn && <Button type="button" variant="secondary" className="px-2 py-1 text-xs" disabled={busy} aria-label={t('gear.signInLabel', { item: g.item })} onClick={() => void run(() => changeCrewGear(viewer, g.id, { action: 'sign_in' }))}>{t('gear.signIn')}</Button>}
          {g.canEdit && <Button type="button" variant="ghost" className="px-2 py-1 text-xs" disabled={busy} aria-label={t('gear.removeLabel', { item: g.item })} onClick={() => void run(() => changeCrewGear(viewer, g.id, { action: 'remove' }))}>{t('remove')}</Button>}
        </div>
      </div>
      {signing && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => changeCrewGear(viewer, g.id, { action: 'sign_out', outFor }))) { setSigning(false); setOutFor(''); }
        }}>
          <label className={`${labelClass} min-w-0 flex-1`}>{t('gear.forWhat')}
            <input className={inputClass} value={outFor} maxLength={CREW_LIMITS.guestFor} onChange={(e) => setOutFor(e.target.value)} />
          </label>
          <Button type="submit" className="px-3 py-2" disabled={busy}>{t('gear.signOut')}</Button>
          <Button type="button" variant="ghost" className="px-2 py-2" onClick={() => setSigning(false)}>{t('common:cancel')}</Button>
        </form>
      )}
      {errors.length > 0 && <ErrorList errors={errors} />}
    </li>
  );
}

function GearTab({ crew }: { crew: CrewDetail }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const { errors, busy, run } = useWrite();
  const [item, setItem] = useState('');
  const [notes, setNotes] = useState('');
  const gear = crew.gear ?? [];
  return (
    <Card as="section" aria-labelledby="crew-gear" className="flex flex-col gap-3 p-5">
      <h2 id="crew-gear" className="font-display text-2xl">{t('gear.title')}</h2>
      <p className="text-sm text-muted">{t('gear.intro')}</p>
      {gear.length === 0 ? <p className="text-sm text-muted">{t('gear.none')}</p> : <ul className="flex flex-col divide-y divide-line" aria-label={t('gear.title')}>{gear.map((g) => <GearItem key={g.id} crew={crew} g={g} />)}</ul>}
      {crew.viewer.member && (
        <form className="flex flex-col gap-3 border-t border-line pt-4" onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => addCrewGear(viewer, crew.id, { item, notes }))) { setItem(''); setNotes(''); }
        }}>
          <h3 className="font-display text-xl">{t('gear.add')}</h3>
          <label className={labelClass}>{t('gear.item')}<input className={inputClass} value={item} maxLength={CREW_LIMITS.item} onChange={(e) => setItem(e.target.value)} /></label>
          <label className={labelClass}>{t('notes')}<input className={inputClass} value={notes} maxLength={CREW_LIMITS.notes} onChange={(e) => setNotes(e.target.value)} /></label>
          <div><Button type="submit" variant="secondary" disabled={busy}>{t('gear.addButton')}</Button></div>
        </form>
      )}
      {errors.length > 0 && <ErrorList errors={errors} />}
    </Card>
  );
}

// The crew area ------------------------------------------------------------------------------------------------------------

function AreaTab({ crew }: { crew: CrewDetail }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const { errors, busy, run } = useWrite();
  const [kind, setKind] = useState<AreaKind>('location');
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const area = crew.area ?? [];
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted">{t('area.intro')}</p>
      <div className="grid gap-5 lg:grid-cols-3">
        {AREA_KINDS.map((k) => {
          const items = area.filter((a) => a.kind === k);
          return (
            <Card key={k} as="section" aria-labelledby={`crew-area-${k}`} className="flex flex-col gap-2 p-5">
              <h2 id={`crew-area-${k}`} className="font-display text-2xl">{t(`area.kinds.${k}`)}</h2>
              {items.length === 0 ? <p className="text-sm text-muted">{t('area.none')}</p> : (
                <ul className="flex flex-col gap-2">
                  {items.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-start gap-2">
                      <span className="min-w-0 flex-1">
                        <span className="block break-words font-medium">{a.name}</span>
                        {a.notes && <span className="block break-words text-xs text-muted">{a.notes}</span>}
                        {a.addedBy && <span className="block text-xs text-muted">{t('area.addedBy', { name: a.addedBy.displayName })}</span>}
                      </span>
                      {a.canRemove && <Button type="button" variant="ghost" className="px-2 py-1 text-xs" disabled={busy} aria-label={t('area.removeLabel', { name: a.name })} onClick={() => void run(() => removeCrewAreaItem(viewer, a.id))}>{t('remove')}</Button>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          );
        })}
      </div>
      {crew.viewer.member && (
        <Card className="p-5">
          <form className="flex flex-col gap-3" onSubmit={async (e) => {
            e.preventDefault();
            if (await run(() => addCrewAreaItem(viewer, crew.id, { kind, name, notes }))) { setName(''); setNotes(''); }
          }}>
            <h3 className="font-display text-xl">{t('area.add')}</h3>
            <label className={labelClass}>{t('area.kind')}
              <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as AreaKind)}>
                {AREA_KINDS.map((k) => <option key={k} value={k}>{t(`area.kindOne.${k}`)}</option>)}
              </select>
            </label>
            <label className={labelClass}>{t('area.name')}<input className={inputClass} value={name} maxLength={CREW_LIMITS.item} onChange={(e) => setName(e.target.value)} /></label>
            <label className={labelClass}>{t('notes')}<input className={inputClass} value={notes} maxLength={CREW_LIMITS.notes} onChange={(e) => setNotes(e.target.value)} /></label>
            <div><Button type="submit" variant="secondary" disabled={busy}>{t('area.addButton')}</Button></div>
          </form>
        </Card>
      )}
      {errors.length > 0 && <ErrorList errors={errors} />}
    </div>
  );
}

// Joining (the leads') ---------------------------------------------------------------------------------------------------------

function JoiningTab({ crew }: { crew: CrewDetail }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const { errors, busy, run } = useWrite();
  const requests = crew.requests ?? [];
  const [profileId, setProfileId] = useState('');
  const [crewRole, setCrewRole] = useState<CrewRole>(crew.openRoles[0] ?? 'production_assistant');
  const [standing, setStanding] = useState<CrewStanding>('member');
  const [guestFor, setGuestFor] = useState('');
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState<OpenRole[]>(openRolesOf(crew));
  const [sent, setSent] = useState(false);
  const busyPeople = [...crew.members.map((m) => m.member.id), ...requests.map((r) => r.person?.id ?? '')];
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card as="section" aria-labelledby="crew-requests" className="flex flex-col gap-3 p-5 lg:col-span-2">
        <h2 id="crew-requests" className="font-display text-2xl">{t('joining.waiting')}</h2>
        {requests.length === 0 ? <p className="text-sm text-muted">{t('joining.none')}</p> : (
          <ul className="flex flex-col divide-y divide-line">
            {requests.map((r) => {
              const who = r.person?.displayName ?? t('someone');
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-2 py-3">
                  <span className="min-w-0 flex-1 text-sm break-words">
                    {r.kind === 'join' ? t('joining.asks', { name: who, role: t(`roles.${r.crewRole}`) }) : t('joining.invited', { name: who, role: t(`roles.${r.crewRole}`) })}
                    {r.standing === 'guest' && <span className="text-muted"> · {t('guestForBadge', { what: r.guestFor })}</span>}
                    {r.standing === 'co_lead' && <span className="text-muted"> · {t('standing.co_lead')}</span>}
                    {r.message && <span className="block text-xs text-muted">“{r.message}”</span>}
                  </span>
                  {r.kind === 'join' ? (
                    <>
                      <Button type="button" className="px-3 py-2" disabled={busy} aria-label={t('joining.acceptLabel', { name: who })} onClick={() => void run(() => answerCrewRequest(viewer, r.id, 'accepted'))}>{t('invites.accept')}</Button>
                      <Button type="button" variant="ghost" className="px-2 py-2" disabled={busy} aria-label={t('joining.declineLabel', { name: who })} onClick={() => void run(() => answerCrewRequest(viewer, r.id, 'declined'))}>{t('invites.decline')}</Button>
                    </>
                  ) : (
                    <Button type="button" variant="ghost" className="px-2 py-2" disabled={busy} aria-label={t('joining.withdrawLabel', { name: who })} onClick={() => void run(() => answerCrewRequest(viewer, r.id, 'withdrawn'))}>{t('withdraw')}</Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Card as="section" aria-labelledby="crew-invite" className="p-5">
        <h2 id="crew-invite" className="font-display text-2xl">{t('joining.invite')}</h2>
        <form className="mt-3 flex flex-col gap-3" onSubmit={async (e) => {
          e.preventDefault();
          setSent(false);
          if (!profileId) return;
          if (await run(() => inviteToCrew(viewer, crew.id, { profileId, crewRole, standing, guestFor, message }))) { setProfileId(''); setMessage(''); setGuestFor(''); setSent(true); }
        }}>
          <MemberPicker value={profileId} onChange={setProfileId} label={t('joining.who')} exclude={busyPeople} />
          <RoleSelect value={crewRole} onChange={setCrewRole} label={t('crewRole')} />
          <StandingSelect value={standing} onChange={setStanding} label={t('standingLabel')} choices={namesCoLeads(crew, viewer) ? undefined : ['member', 'guest']} />
          {standing === 'guest' && <label className={labelClass}>{t('guestFor')}<input className={inputClass} value={guestFor} maxLength={CREW_LIMITS.guestFor} onChange={(e) => setGuestFor(e.target.value)} /></label>}
          <label className={labelClass}>{t('ask.message')}<textarea className={`${inputClass} min-h-16`} value={message} maxLength={CREW_LIMITS.message} onChange={(e) => setMessage(e.target.value)} /></label>
          {sent && <p role="status" className="text-sm text-success">{t('joining.sent')}</p>}
          <div><Button type="submit" disabled={busy || !profileId}>{t('joining.inviteButton')}</Button></div>
        </form>
      </Card>
      <Card as="section" aria-labelledby="crew-open-roles" className="flex flex-col gap-3 p-5">
        <h2 id="crew-open-roles" className="font-display text-2xl">{t('openRoles')}</h2>
        <OpenRolesEditor value={open} onChange={setOpen} />
        <div><Button type="button" variant="secondary" disabled={busy} onClick={() => void run(() => editCrew(viewer, crew.id, { openRoles: open }))}>{t('saveOpenRoles')}</Button></div>
      </Card>
      {errors.length > 0 && <div className="lg:col-span-2"><ErrorList errors={errors} /></div>}
    </div>
  );
}

// Editing (the leads') ------------------------------------------------------------------------------------------------------

function EditCrewDialog({ crew, onClose }: { crew: CrewDetail; onClose: () => void }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const { errors, busy, run } = useWrite();
  const [name, setName] = useState(crew.name);
  const [tagline, setTagline] = useState(crew.tagline);
  const [about, setAbout] = useState(crew.about);
  const [homeBase, setHomeBase] = useState(crew.homeBase);
  const [workMode, setWorkMode] = useState<WorkMode>(crew.workMode);
  const [nowWorkingOn, setNowWorkingOn] = useState(crew.nowWorkingOn);
  const [open, setOpen] = useState<OpenRole[]>(openRolesOf(crew));
  return (
    <AdminDialog title={t('editTitle', { name: crew.name })} description={t('editDescription')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        if (await run(() => editCrew(viewer, crew.id, { name, tagline, about, homeBase, workMode, nowWorkingOn, openRoles: open }))) onClose();
      }}>
        <label className={labelClass}>{t('form.name')}<input className={inputClass} value={name} maxLength={CREW_LIMITS.name} onChange={(e) => setName(e.target.value)} /></label>
        <label className={labelClass}>{t('form.tagline')}<input className={inputClass} value={tagline} maxLength={CREW_LIMITS.tagline} onChange={(e) => setTagline(e.target.value)} /></label>
        <label className={labelClass}>{t('form.about')}<textarea className={`${inputClass} min-h-24`} value={about} maxLength={CREW_LIMITS.about} onChange={(e) => setAbout(e.target.value)} /></label>
        <WorkModeField value={workMode} onChange={setWorkMode} />
        <label className={labelClass}>{workMode === 'remote' ? t('form.homeBaseOptional') : t('form.homeBase')}<input className={inputClass} value={homeBase} maxLength={CREW_LIMITS.homeBase} onChange={(e) => setHomeBase(e.target.value)} /></label>
        <label className={labelClass}>{t('nowWorkingOn')}<input className={inputClass} value={nowWorkingOn} maxLength={CREW_LIMITS.nowWorkingOn} onChange={(e) => setNowWorkingOn(e.target.value)} /></label>
        <OpenRolesEditor value={open} onChange={setOpen} />
        {errors.length > 0 && <ErrorList errors={errors} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
          <Button type="submit" disabled={busy}>{t('saveChanges')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
