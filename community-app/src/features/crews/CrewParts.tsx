/**
 * Independent Crews (Joey, Dec 2, 2026): the pieces the directory, the crew page, Start a crew, Discover and Saved share.
 * Faces are rounded squares like every avatar here; open roles a crew lets anyone anywhere fill carry a "Remote OK" chip.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { useState } from 'react';
import { Link } from 'react-router';
import { getMembers, isModuleOn } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import {
  CREW_LIMITS, CREW_ROLES, askToJoin, isRemoteCrew, saveCrew,
  type CrewCard, type CrewRole, type CrewStanding, type OpenRole, type WorkMode,
} from '@/core/crews';
import { fmtNumber, useT } from '@/core/i18n';
import { isSuperAdmin } from '@/core/permissions';
import type { Viewer } from '@/core/types';
import { Avatar, Button, ButtonLink, Card, ErrorList, Icon, Pill } from '@/design-system';
import { AdminDialog, inputClass, labelClass } from '@/features/admin/AdminDialog';

/** Crews' query key: who is looking, and the preview store's version, so a change shows straight away. */
export function useCrewsKey() {
  const { account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  return [account.id, version] as const;
}
/** After a write: every crew list and page reads again. */
export function useCrewsRefresh() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: ['crews'] });
}

export const crewsOn = () => isModuleOn('independent_crews');
/** Crews are for signed-in members while the switch is on; the Super Admin sees them while it's off, to set them up. */
export const canSeeCrews = (v: Viewer) => Boolean(v.member) && (crewsOn() || isSuperAdmin(v));

/** "Independent Crews are off: only you see this." for the Super Admin while the module is off. */
export function CrewsOffNote() {
  const { t } = useT('crews');
  if (crewsOn()) return null;
  return (
    <div role="note" className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-tungsten/40 bg-tungsten-soft px-4 py-3 text-sm">
      <Icon name="lock" className="size-4 text-tungsten" />
      <span className="min-w-0 flex-1 break-words">{t('off')}</span>
      <ButtonLink to="/admin?tab=modules" variant="secondary" className="px-3 py-1.5 text-xs">{t('turnOn')}</ButtonLink>
    </div>
  );
}

export function useRoleName() {
  const { t } = useT('crews');
  return (r: CrewRole) => t(`roles.${r}`);
}

/** An open role, with its Remote OK chip when anyone anywhere can fill it. */
export function RoleChip({ role, remote }: { role: CrewRole; remote?: boolean }) {
  const { t } = useT('crews');
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-1 rounded-lg border border-line bg-surface-2 px-2 py-1 text-xs">
      <span className="break-words">{t(`roles.${role}`)}</span>
      {remote && <span className="rounded-md bg-tungsten-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-tungsten">{t('remoteOk')}</span>}
    </span>
  );
}

/** Where a crew works: its home base, or "Remote · Anywhere" for a Remote crew. */
export function crewPlace(t: (k: string, o?: Record<string, unknown>) => string, c: Pick<CrewCard, 'workMode' | 'homeBase'>): string {
  if (isRemoteCrew(c)) return c.homeBase ? t('remoteFrom', { place: c.homeBase }) : t('remoteAnywhere');
  return c.homeBase || t('noHomeBase');
}

export function StatusPill({ crew }: { crew: Pick<CrewCard, 'status'> }) {
  const { t } = useT('crews');
  if (crew.status === 'approved') return null;
  return <Pill tone="tungsten">{t(`status.${crew.status}`)}</Pill>;
}

/** Save or unsave a crew (it shows on Saved). */
export function SaveCrewButton({ crew }: { crew: Pick<CrewCard, 'id' | 'name' | 'saved' | 'status'> }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const refresh = useCrewsRefresh();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  if (crew.status !== 'approved' || !viewer.member) return null;
  return (
    <span className="inline-flex flex-col gap-1">
      <Button type="button" variant="ghost" className="px-2 py-2" disabled={busy} aria-pressed={crew.saved}
        aria-label={crew.saved ? t('unsaveLabel', { name: crew.name }) : t('saveLabel', { name: crew.name })}
        onClick={async () => { setBusy(true); const r = await saveCrew(viewer, crew.id, !crew.saved); setBusy(false); setErrors(r.ok ? [] : r.errors); if (r.ok) refresh(); }}>
        {crew.saved ? t('saved') : t('save')}
      </Button>
      {errors.length > 0 && <ErrorList errors={errors} />}
    </span>
  );
}

/** Member faces, as rounded squares. */
export function Faces({ crew }: { crew: Pick<CrewCard, 'faces' | 'memberCount' | 'name'> }) {
  const { t } = useT('crews');
  return (
    <div className="flex flex-wrap items-center gap-2">
      <ul className="flex -space-x-2" aria-label={t('facesLabel', { name: crew.name })}>
        {crew.faces.map((f) => <li key={f.id} title={f.displayName}><Avatar member={f} size="sm" onlineDot={false} /></li>)}
      </ul>
      <span className="text-xs text-muted">{t('memberCount', { count: crew.memberCount, n: fmtNumber(crew.memberCount) })}</span>
    </div>
  );
}

/** A crew's card: name, tagline, home base or "Remote · Anywhere", faces, open roles, work count and Save. */
export function CrewCardView({ crew, children, headingLevel = 'h2' }: { crew: CrewCard; children?: React.ReactNode; headingLevel?: 'h2' | 'h3' }) {
  const { t } = useT('crews');
  const H = headingLevel;
  return (
    <Card as="article" className="flex h-full flex-col gap-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <H className="font-display text-2xl break-words"><Link to={`/crews/${crew.slug}`} className="hover:underline">{crew.name}</Link></H>
          <p className="mt-0.5 flex flex-wrap items-center gap-1 text-sm text-muted break-words">
            <Icon name={isRemoteCrew(crew) ? 'globe' : 'pin'} className="size-4 shrink-0" />
            <span className="min-w-0 break-words">{crewPlace(t, crew)}</span>
            {crew.workMode === 'both' && <span className="text-xs">· {t('workMode.both')}</span>}
          </p>
        </div>
        <StatusPill crew={crew} />
      </div>
      {crew.tagline && <p className="text-sm break-words">{crew.tagline}</p>}
      {crew.status === 'declined' && crew.decisionNote && <p className="text-xs text-muted break-words">{t('declinedNote', { note: crew.decisionNote })}</p>}
      <Faces crew={crew} />
      {crew.openRoles.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('lookingFor')}</p>
          <ul className="flex flex-wrap gap-1.5" aria-label={t('openRolesLabel', { name: crew.name })}>
            {crew.openRoles.map((r) => <li key={r}><RoleChip role={r} remote={crew.remoteRoles.includes(r)} /></li>)}
          </ul>
        </div>
      )}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-xs text-muted">{t('workCount', { count: crew.workCount, n: fmtNumber(crew.workCount) })}</span>
        <span className="flex flex-wrap items-center gap-1">
          <SaveCrewButton crew={crew} />
          <ButtonLink to={`/crews/${crew.slug}`} variant="ghost" className="px-2 py-2" aria-label={t('openLabel', { name: crew.name })}>{t('open')}</ButtonLink>
        </span>
      </div>
      {children}
    </Card>
  );
}

export function RoleSelect({ value, onChange, label, producer = false, id }: { value: CrewRole; onChange: (r: CrewRole) => void; label: string; producer?: boolean; id?: string }) {
  const { t } = useT('crews');
  return (
    <label className={labelClass}>{label}
      <select id={id} className={inputClass} value={value} onChange={(e) => onChange(e.target.value as CrewRole)}>
        {CREW_ROLES.filter((r) => producer || r !== 'producer').map((r) => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
      </select>
    </label>
  );
}

export function StandingSelect({ value, onChange, label, choices = ['member', 'co_lead', 'guest'] }: { value: CrewStanding; onChange: (s: CrewStanding) => void; label: string; choices?: CrewStanding[] }) {
  const { t } = useT('crews');
  return (
    <label className={labelClass}>{label}
      <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value as CrewStanding)}>
        {choices.map((s) => <option key={s} value={s}>{t(`standing.${s}`)}</option>)}
      </select>
    </label>
  );
}

export function WorkModeField({ value, onChange }: { value: WorkMode; onChange: (m: WorkMode) => void }) {
  const { t } = useT('crews');
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('howWeWork')}</legend>
      <div className="flex flex-wrap gap-3">
        {(['in_person', 'remote', 'both'] as const).map((m) => (
          <label key={m} className="inline-flex items-center gap-2 text-sm">
            <input type="radio" name="work-mode" value={m} checked={value === m} onChange={() => onChange(m)} />{t(`workMode.${m}`)}
          </label>
        ))}
      </div>
      <p className="text-xs text-muted">{t('howWeWorkHint')}</p>
    </fieldset>
  );
}

/** Open roles: pick roles, and tick Remote OK on the ones anyone anywhere can fill. */
export function OpenRolesEditor({ value, onChange }: { value: OpenRole[]; onChange: (v: OpenRole[]) => void }) {
  const { t } = useT('crews');
  const [pick, setPick] = useState<CrewRole>('editor');
  const has = new Set(value.map((o) => o.crewRole));
  const choices = CREW_ROLES.filter((r) => r !== 'producer' && !has.has(r));
  const chosen = choices.includes(pick) ? pick : choices[0];
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('openRoles')}</legend>
      {value.length === 0 ? <p className="text-sm text-muted">{t('noOpenRoles')}</p> : (
        <ul className="flex flex-col gap-1.5" aria-label={t('openRoles')}>
          {value.map((o) => (
            <li key={o.crewRole} className="flex flex-wrap items-center gap-3 text-sm">
              <span className="min-w-0 flex-1 break-words">{t(`roles.${o.crewRole}`)}</span>
              <label className="inline-flex items-center gap-1.5 text-xs">
                <input type="checkbox" checked={o.remoteOk} aria-label={t('remoteOkFor', { role: t(`roles.${o.crewRole}`) })}
                  onChange={(e) => onChange(value.map((x) => (x.crewRole === o.crewRole ? { ...x, remoteOk: e.target.checked } : x)))} />
                {t('remoteOk')}
              </label>
              <Button type="button" variant="ghost" className="px-2 py-1 text-xs" aria-label={t('removeRole', { role: t(`roles.${o.crewRole}`) })}
                onClick={() => onChange(value.filter((x) => x.crewRole !== o.crewRole))}>{t('remove')}</Button>
            </li>
          ))}
        </ul>
      )}
      {chosen && value.length < CREW_LIMITS.openRoles && (
        <div className="flex flex-wrap items-end gap-2">
          <label className={clsx(labelClass, 'min-w-0 flex-1')}>{t('addOpenRole')}
            <select className={inputClass} value={chosen} onChange={(e) => setPick(e.target.value as CrewRole)}>
              {choices.map((r) => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
            </select>
          </label>
          <Button type="button" variant="secondary" className="px-3 py-2" onClick={() => onChange([...value, { crewRole: chosen, remoteOk: false }])}>{t('add')}</Button>
        </div>
      )}
    </fieldset>
  );
}

/** Pick a member by name, from the member directory. */
export function MemberPicker({ value, onChange, label, exclude = [] }: { value: string; onChange: (id: string) => void; label: string; exclude?: string[] }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const key = useCrewsKey();
  const [q, setQ] = useState('');
  const { data = [] } = useQuery({ queryKey: ['crews', 'member-search', q, ...key], queryFn: () => getMembers({ query: q }, viewer) });
  const people = data.filter((m) => m.id !== viewer.member?.id && !exclude.includes(m.id)).slice(0, 30);
  return (
    <div className="flex flex-col gap-2">
      <label className={labelClass}>{t('searchMembers')}
        <input type="search" className={inputClass} value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <label className={labelClass}>{label}
        <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{t('pickMember')}</option>
          {people.map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
        </select>
      </label>
    </div>
  );
}

/** Ask to join a crew: pick the role; a guest says which project or challenge they join for. */
export function AskToJoinDialog({ crew, role, onClose, onDone }: { crew: Pick<CrewCard, 'id' | 'name' | 'openRoles'>; role?: CrewRole; onClose: () => void; onDone?: () => void }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const refresh = useCrewsRefresh();
  const [crewRole, setCrewRole] = useState<CrewRole>(role ?? crew.openRoles[0] ?? 'production_assistant');
  const [standing, setStanding] = useState<'member' | 'guest'>('member');
  const [guestFor, setGuestFor] = useState('');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <AdminDialog title={t('ask.title', { name: crew.name })} description={t('ask.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={async (e) => {
        e.preventDefault();
        if (standing === 'guest' && guestFor.trim().length < 2) return setErrors([t('ask.guestForNeeded')]);
        setBusy(true);
        const r = await askToJoin(viewer, crew.id, { crewRole, standing, guestFor, message });
        setBusy(false);
        if (!r.ok) return setErrors(r.errors);
        refresh();
        onDone?.();
        onClose();
      }}>
        <RoleSelect value={crewRole} onChange={setCrewRole} label={t('ask.role')} />
        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('ask.as')}</legend>
          <label className="inline-flex items-center gap-2 text-sm"><input type="radio" name="ask-standing" checked={standing === 'member'} onChange={() => setStanding('member')} />{t('ask.asMember')}</label>
          <label className="inline-flex items-center gap-2 text-sm"><input type="radio" name="ask-standing" checked={standing === 'guest'} onChange={() => setStanding('guest')} />{t('ask.asGuest')}</label>
        </fieldset>
        {standing === 'guest' && (
          <label className={labelClass}>{t('guestFor')}
            <input className={inputClass} value={guestFor} maxLength={CREW_LIMITS.guestFor} onChange={(e) => setGuestFor(e.target.value)} />
          </label>
        )}
        <label className={labelClass}>{t('ask.message')}
          <textarea className={`${inputClass} min-h-20`} value={message} maxLength={CREW_LIMITS.message} onChange={(e) => setMessage(e.target.value)} />
        </label>
        {errors.length > 0 && <ErrorList errors={errors} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
          <Button type="submit" disabled={busy}>{t('ask.send')}</Button>
        </div>
      </form>
    </AdminDialog>
  );
}
