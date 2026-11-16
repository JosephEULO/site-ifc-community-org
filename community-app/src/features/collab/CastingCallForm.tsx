/**
 * Posting or editing a casting call (Casting Calls module, 2026-11-16): the call, its roles (one to twelve, each with
 * its kind, age range, gender and notes), union status, kind of production, how auditions work, and an optional link
 * to one of the poster's projects (that project's "Cast Needed" counts its roles). Used in every layout.
 */
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { getProjects } from '@/core/api';
import {
  AUDITION_LABELS, blankRole, callRoles, CASTING_ROLE_LIMITS, PRODUCTION_LABELS, ROLE_KIND_LABELS, saveCastingCall, UNION_LABELS,
  type AuditionType, type CastingCall, type CastingRole, type CastingRoleKind, type NewCastingCall, type ProductionType, type UnionStatus,
} from '@/core/collab';
import { useViewer } from '@/core/auth/useViewer';
import { isSuperAdmin } from '@/core/permissions';
import { Button } from '@/design-system';
import { AdminDialog, Errors, inputClass, labelClass } from '../admin/AdminDialog';
import { useAdminMutation } from '../admin/useAdminMutation';

function initial(call: CastingCall | undefined, projectId: string | undefined): NewCastingCall {
  if (call) {
    return {
      title: call.title, roleName: call.roleName, description: call.description, paid: call.paid, pay: call.pay, shootDates: call.shootDates, location: call.location,
      remote: call.remote, applyBy: call.applyBy, projectId: call.projectId, status: call.status, roles: callRoles(call), unionStatus: call.unionStatus ?? null,
      productionType: call.productionType ?? null, audition: call.audition ?? null, auditionNotes: call.auditionNotes ?? '',
    };
  }
  return {
    title: '', roleName: '', description: '', paid: false, pay: '', shootDates: '', location: '', remote: false, applyBy: null, projectId: projectId ?? null,
    roles: [blankRole()], unionStatus: 'non_union', productionType: 'short', audition: 'self_tape', auditionNotes: '',
  };
}

function RoleEditor({ role, index, count, onChange, onRemove }: { role: CastingRole; index: number; count: number; onChange: (r: CastingRole) => void; onRemove: () => void }) {
  const set = <K extends keyof CastingRole>(k: K, v: CastingRole[K]) => onChange({ ...role, [k]: v });
  const label = `Role ${index + 1}`;
  return (
    <fieldset className="flex flex-col gap-3 border border-line p-4">
      <legend className="px-1 text-sm font-medium">{label}{role.name.trim() ? `: ${role.name.trim()}` : ''}</legend>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
        <label className={labelClass}>Character or part<input value={role.name} maxLength={CASTING_ROLE_LIMITS.name} onChange={(e) => set('name', e.target.value)} className={inputClass} placeholder="Marisol, 30s" /></label>
        <label className={labelClass}>Kind of role
          <select value={role.kind ?? ''} onChange={(e) => set('kind', (e.target.value || null) as CastingRoleKind | null)} className={inputClass}>
            <option value="">Not set</option>
            {Object.entries(ROLE_KIND_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className={labelClass}>Playing age<input value={role.ageRange} maxLength={CASTING_ROLE_LIMITS.ageRange} onChange={(e) => set('ageRange', e.target.value)} className={inputClass} placeholder="30 to 40" /></label>
        <label className={labelClass}>Gender<input value={role.gender} maxLength={CASTING_ROLE_LIMITS.gender} onChange={(e) => set('gender', e.target.value)} className={inputClass} placeholder="Any" /></label>
      </div>
      <label className={labelClass}>About this role (optional)<textarea value={role.description} rows={2} maxLength={CASTING_ROLE_LIMITS.description} onChange={(e) => set('description', e.target.value)} className={inputClass} /></label>
      {count > 1 && <div><Button type="button" variant="ghost" className="px-3 py-1.5" onClick={onRemove}>Remove {label.toLowerCase()}</Button></div>}
    </fieldset>
  );
}

export function CastingCallForm({ call, projectId, onClose }: { call?: CastingCall; projectId?: string; onClose: () => void }) {
  const { viewer } = useViewer();
  const ids = { project: useId() };
  const [input, setInput] = useState<NewCastingCall>(() => initial(call, projectId));
  const set = <K extends keyof NewCastingCall>(k: K, v: NewCastingCall[K]) => setInput((i) => ({ ...i, [k]: v }));
  const roles = input.roles ?? [];
  const setRoles = (next: CastingRole[]) => setInput((i) => ({ ...i, roles: next, roleName: next[0]?.name.trim() ?? '' }));
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: getProjects, enabled: !call });
  const mine = projects.filter((p) => p.kind === 'Project' && p.status !== 'closed' && (p.ownerId === viewer.member?.id || isSuperAdmin(viewer)));
  const save = useAdminMutation(() => saveCastingCall(viewer, call?.id ?? null, { ...input, roleName: roles[0]?.name.trim() ?? input.roleName }), onClose);
  return (
    <AdminDialog title={call ? 'Edit casting call' : 'Post a casting call'} description="Members from the Talent tier up can apply. Their applications come to you only." onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <label className={labelClass}>Title<input value={input.title} maxLength={100} onChange={(e) => set('title', e.target.value)} className={inputClass} placeholder="Two leads for a short drama" /></label>
        {!call && mine.length > 0 && (
          <label htmlFor={ids.project} className={labelClass}>For one of your projects (optional)
            <select id={ids.project} value={input.projectId ?? ''} onChange={(e) => set('projectId', e.target.value || null)} className={inputClass}>
              <option value="">Not for a project</option>
              {mine.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </label>
        )}
        <label className={labelClass}>About the project and the shoot<textarea value={input.description} rows={4} maxLength={3000} onChange={(e) => set('description', e.target.value)} className={inputClass} /></label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={labelClass}>Production
            <select value={input.productionType ?? ''} onChange={(e) => set('productionType', (e.target.value || null) as ProductionType | null)} className={inputClass}>
              <option value="">Not set</option>
              {Object.entries(PRODUCTION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className={labelClass}>Union status
            <select value={input.unionStatus ?? ''} onChange={(e) => set('unionStatus', (e.target.value || null) as UnionStatus | null)} className={inputClass}>
              <option value="">Not set</option>
              {Object.entries(UNION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className={labelClass}>Auditions
            <select value={input.audition ?? ''} onChange={(e) => set('audition', (e.target.value || null) as AuditionType | null)} className={inputClass}>
              <option value="">Not set</option>
              {Object.entries(AUDITION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        </div>

        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium">Roles <span className="font-normal text-muted">({roles.length} of {CASTING_ROLE_LIMITS.roles})</span></p>
          {roles.map((r, i) => (
            <RoleEditor key={r.id} role={r} index={i} count={roles.length}
              onChange={(next) => setRoles(roles.map((x) => (x.id === r.id ? next : x)))}
              onRemove={() => setRoles(roles.filter((x) => x.id !== r.id))} />
          ))}
          {roles.length < CASTING_ROLE_LIMITS.roles && (
            <div><Button type="button" variant="secondary" onClick={() => setRoles([...roles, blankRole(roles.map((x) => x.id))])}>Add another role</Button></div>
          )}
        </div>

        <label className={labelClass}>Audition notes (optional)<textarea value={input.auditionNotes ?? ''} rows={3} maxLength={CASTING_ROLE_LIMITS.auditionNotes} onChange={(e) => set('auditionNotes', e.target.value)} className={inputClass} placeholder="What to put in a self-tape, where sides come from, callback dates" /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={input.paid} onChange={(e) => set('paid', e.target.checked)} />These roles are paid</label>
        {input.paid && <label className={labelClass}>What it pays<input value={input.pay} maxLength={120} onChange={(e) => set('pay', e.target.value)} className={inputClass} placeholder="$200 a day" /></label>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>Shoot dates<input value={input.shootDates} maxLength={120} onChange={(e) => set('shootDates', e.target.value)} className={inputClass} /></label>
          <label className={labelClass}>Apply by<input type="date" value={input.applyBy ?? ''} onChange={(e) => set('applyBy', e.target.value || null)} className={inputClass} /></label>
          <label className={labelClass}>Location<input value={input.location} maxLength={100} onChange={(e) => set('location', e.target.value)} className={inputClass} placeholder="Elizabeth, NJ" /></label>
          <label className="flex items-center gap-2 self-end pb-3 text-sm"><input type="checkbox" checked={input.remote} onChange={(e) => set('remote', e.target.checked)} />Can be done remotely</label>
        </div>
        {call && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={(input.status ?? call.status) === 'closed'} onChange={(e) => set('status', e.target.checked ? 'closed' : 'open')} />Closed to new applications</label>}
        <Errors errors={save.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={save.pending}>{call ? 'Save' : 'Post casting call'}</Button></div>
      </form>
    </AdminDialog>
  );
}
