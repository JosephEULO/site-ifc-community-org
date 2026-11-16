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
import { useCollabLabels } from './labels';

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
  const L = useCollabLabels();
  const { t } = L;
  const n = index + 1;
  return (
    <fieldset className="flex flex-col gap-3 border border-line p-4">
      <legend className="px-1 text-sm font-medium">{role.name.trim() ? t('RoleEditor.legendNamed', { n, name: role.name.trim() }) : t('RoleEditor.legend', { n })}</legend>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
        <label className={labelClass}>{t('RoleEditor.name')}<input value={role.name} maxLength={CASTING_ROLE_LIMITS.name} onChange={(e) => set('name', e.target.value)} className={inputClass} placeholder={t('RoleEditor.namePlaceholder')} /></label>
        <label className={labelClass}>{t('RoleEditor.kind')}
          <select value={role.kind ?? ''} onChange={(e) => set('kind', (e.target.value || null) as CastingRoleKind | null)} className={inputClass}>
            <option value="">{t('JobForm.notSet')}</option>
            {(Object.keys(ROLE_KIND_LABELS) as CastingRoleKind[]).map((v) => <option key={v} value={v}>{L.roleKind(v)}</option>)}
          </select>
        </label>
        <label className={labelClass}>{t('RoleEditor.age')}<input value={role.ageRange} maxLength={CASTING_ROLE_LIMITS.ageRange} onChange={(e) => set('ageRange', e.target.value)} className={inputClass} placeholder={t('RoleEditor.agePlaceholder')} /></label>
        <label className={labelClass}>{t('RoleEditor.gender')}<input value={role.gender} maxLength={CASTING_ROLE_LIMITS.gender} onChange={(e) => set('gender', e.target.value)} className={inputClass} placeholder={t('RoleEditor.genderPlaceholder')} /></label>
      </div>
      <label className={labelClass}>{t('RoleEditor.about')}<textarea value={role.description} rows={2} maxLength={CASTING_ROLE_LIMITS.description} onChange={(e) => set('description', e.target.value)} className={inputClass} /></label>
      {count > 1 && <div><Button type="button" variant="ghost" className="px-3 py-1.5" onClick={onRemove}>{t('RoleEditor.remove', { n })}</Button></div>}
    </fieldset>
  );
}

export function CastingCallForm({ call, projectId, onClose }: { call?: CastingCall; projectId?: string; onClose: () => void }) {
  const { viewer } = useViewer();
  const L = useCollabLabels();
  const { t } = L;
  const ids = { project: useId() };
  const [input, setInput] = useState<NewCastingCall>(() => initial(call, projectId));
  const set = <K extends keyof NewCastingCall>(k: K, v: NewCastingCall[K]) => setInput((i) => ({ ...i, [k]: v }));
  const roles = input.roles ?? [];
  const setRoles = (next: CastingRole[]) => setInput((i) => ({ ...i, roles: next, roleName: next[0]?.name.trim() ?? '' }));
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: getProjects, enabled: !call });
  const mine = projects.filter((p) => p.kind === 'Project' && p.status !== 'closed' && (p.ownerId === viewer.member?.id || isSuperAdmin(viewer)));
  const save = useAdminMutation(() => saveCastingCall(viewer, call?.id ?? null, { ...input, roleName: roles[0]?.name.trim() ?? input.roleName }), onClose);
  return (
    <AdminDialog title={call ? t('CastingCallForm.editTitle') : t('CastingPage.post')} description={t('CastingCallForm.description')} onClose={onClose}>
      <form className="mt-5 flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
        <label className={labelClass}>{t('JobForm.title')}<input value={input.title} maxLength={100} onChange={(e) => set('title', e.target.value)} className={inputClass} placeholder={t('CastingCallForm.titlePlaceholder')} /></label>
        {!call && mine.length > 0 && (
          <label htmlFor={ids.project} className={labelClass}>{t('CastingCallForm.project')}
            <select id={ids.project} value={input.projectId ?? ''} onChange={(e) => set('projectId', e.target.value || null)} className={inputClass}>
              <option value="">{t('CastingCallForm.noProject')}</option>
              {mine.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </label>
        )}
        <label className={labelClass}>{t('CastingCallForm.about')}<textarea value={input.description} rows={4} maxLength={3000} onChange={(e) => set('description', e.target.value)} className={inputClass} /></label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={labelClass}>{t('CastingCallForm.production')}
            <select value={input.productionType ?? ''} onChange={(e) => set('productionType', (e.target.value || null) as ProductionType | null)} className={inputClass}>
              <option value="">{t('JobForm.notSet')}</option>
              {(Object.keys(PRODUCTION_LABELS) as ProductionType[]).map((v) => <option key={v} value={v}>{L.production(v)}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t('JobForm.union')}
            <select value={input.unionStatus ?? ''} onChange={(e) => set('unionStatus', (e.target.value || null) as UnionStatus | null)} className={inputClass}>
              <option value="">{t('JobForm.notSet')}</option>
              {(Object.keys(UNION_LABELS) as UnionStatus[]).map((v) => <option key={v} value={v}>{L.union(v)}</option>)}
            </select>
          </label>
          <label className={labelClass}>{t('CastingCallForm.auditions')}
            <select value={input.audition ?? ''} onChange={(e) => set('audition', (e.target.value || null) as AuditionType | null)} className={inputClass}>
              <option value="">{t('JobForm.notSet')}</option>
              {(Object.keys(AUDITION_LABELS) as AuditionType[]).map((v) => <option key={v} value={v}>{L.audition(v)}</option>)}
            </select>
          </label>
        </div>

        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium">{t('CastingCallForm.roles')} <span className="font-normal text-muted">{t('CastingCallForm.rolesCount', { n: roles.length, max: CASTING_ROLE_LIMITS.roles })}</span></p>
          {roles.map((r, i) => (
            <RoleEditor key={r.id} role={r} index={i} count={roles.length}
              onChange={(next) => setRoles(roles.map((x) => (x.id === r.id ? next : x)))}
              onRemove={() => setRoles(roles.filter((x) => x.id !== r.id))} />
          ))}
          {roles.length < CASTING_ROLE_LIMITS.roles && (
            <div><Button type="button" variant="secondary" onClick={() => setRoles([...roles, blankRole(roles.map((x) => x.id))])}>{t('CastingCallForm.addRole')}</Button></div>
          )}
        </div>

        <label className={labelClass}>{t('CastingCallForm.notes')}<textarea value={input.auditionNotes ?? ''} rows={3} maxLength={CASTING_ROLE_LIMITS.auditionNotes} onChange={(e) => set('auditionNotes', e.target.value)} className={inputClass} placeholder={t('CastingCallForm.notesPlaceholder')} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={input.paid} onChange={(e) => set('paid', e.target.checked)} />{t('CastingCallForm.paid')}</label>
        {input.paid && <label className={labelClass}>{t('CastingCallForm.pay')}<input value={input.pay} maxLength={120} onChange={(e) => set('pay', e.target.value)} className={inputClass} placeholder={t('CastingCallForm.payPlaceholder')} /></label>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>{t('CastingCallPage.shootDates')}<input value={input.shootDates} maxLength={120} onChange={(e) => set('shootDates', e.target.value)} className={inputClass} /></label>
          <label className={labelClass}>{t('JobForm.applyBy')}<input type="date" value={input.applyBy ?? ''} onChange={(e) => set('applyBy', e.target.value || null)} className={inputClass} /></label>
          <label className={labelClass}>{t('JobForm.location')}<input value={input.location} maxLength={100} onChange={(e) => set('location', e.target.value)} className={inputClass} placeholder={t('CastingCallForm.locationPlaceholder')} /></label>
          <label className="flex items-center gap-2 self-end pb-3 text-sm"><input type="checkbox" checked={input.remote} onChange={(e) => set('remote', e.target.checked)} />{t('JobForm.remote')}</label>
        </div>
        {call && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={(input.status ?? call.status) === 'closed'} onChange={(e) => set('status', e.target.checked ? 'closed' : 'open')} />{t('CastingCallForm.closed')}</label>}
        <Errors errors={save.errors} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button><Button type="submit" disabled={save.pending}>{call ? t('common:save') : t('CastingCallForm.postCall')}</Button></div>
      </form>
    </AdminDialog>
  );
}
