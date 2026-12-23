import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ProfessionalRole } from '@/core/taxonomy';
import { addRole, editRole, getAdminSettings, renameRoleGroup, setRoleRetired } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { categories, departments, portfolioSections } from '@/core/taxonomy';
import { Button, Card, Icon, Pill, Skeleton } from '@/design-system';
import { useAdminMutation } from './useAdminMutation';
import { fmtNumber, t, useT } from '@/core/i18n';

const inputClass = 'w-full border border-line bg-[var(--color-input)] px-3 py-2.5 text-sm text-text focus:border-tungsten focus:outline-none not-[select]:[unicode-bidi:plaintext]';
const labelClass = 'flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted';

function AddRoleForm({ onAdded }: { onAdded: (role: ProfessionalRole) => void }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const [label, setLabel] = useState('');
  const [categoryId, setCategoryId] = useState(categories[2]!.id);
  const [department, setDepartment] = useState('');
  const [aliases, setAliases] = useState('');
  const [sections, setSections] = useState<string[]>([]);
  const [added, setAdded] = useState<string | null>(null);
  const add = useAdminMutation(() => addRole(viewer, { label, categoryId, department, aliases, portfolioSections: sections }), (role) => {
    setAdded(role.label);
    onAdded(role);
    setLabel(''); setAliases(''); setSections([]);
  });

  return (
    <Card as="section" className="p-6">
      <h3 className="font-display text-2xl">{t('AddRoleForm.title')}</h3>
      <p className="mt-1 text-sm text-muted">{t('AddRoleForm.intro')}</p>
      <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setAdded(null); add.run(undefined); }}>
        <label className={labelClass}>{t('RoleForm.name')}<input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t('AddRoleForm.namePlaceholder')} className={inputClass} /></label>
        <label className={labelClass}>
          {t('RoleForm.category')}
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={inputClass}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label className={labelClass}>
          {t('RoleForm.department')}
          <select value={department} onChange={(e) => setDepartment(e.target.value)} className={inputClass}>
            <option value="">{t('RoleForm.none')}</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </label>
        <label className={`${labelClass} sm:col-span-2`}>{t('AddRoleForm.aliases')}<input value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder={t('AddRoleForm.aliasesPlaceholder')} className={inputClass} /></label>
        <fieldset className="sm:col-span-2">
          <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('AddRoleForm.sections')}</legend>
          <div className="flex flex-wrap gap-2">
            {portfolioSections.map((p) => {
              const on = sections.includes(p.id);
              return (
                <label key={p.id} className={`cursor-pointer border px-3 py-1.5 text-sm transition ${on ? 'border-tungsten bg-surface-2 text-text' : 'border-line text-muted hover:text-text'}`}>
                  <input type="checkbox" className="sr-only" checked={on} onChange={() => setSections((s) => (on ? s.filter((x) => x !== p.id) : [...s, p.id]))} />
                  {p.label}
                </label>
              );
            })}
          </div>
        </fieldset>
        {add.errors.length > 0 && <ul role="alert" className="list-disc ps-5 text-sm text-danger sm:col-span-2">{add.errors.map((m) => <li key={m}>{m}</li>)}</ul>}
        {added && <p role="status" className="text-sm text-tungsten sm:col-span-2">{t('AddRoleForm.added', { label: added })}</p>}
        <Button type="submit" disabled={add.pending} className="self-start">{add.pending ? t('AddRoleForm.adding') : t('AddRoleForm.submit')}</Button>
      </form>
    </Card>
  );
}

/** Rename a role or move it to another category or department (Joey, 2026-11-12). */
function EditRoleForm({ role, onDone }: { role: ProfessionalRole; onDone: (role: ProfessionalRole | null) => void }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const [label, setLabel] = useState(role.label);
  const [categoryId, setCategoryId] = useState(role.categoryId);
  const [department, setDepartment] = useState(role.department ?? '');
  const save = useAdminMutation(() => editRole(viewer, role.id, { label, categoryId, department }), (saved) => onDone(saved));
  return (
    <form aria-label={t('RolesPanel.changeLabel', { label: role.label })} className="grid gap-3 py-3" onSubmit={(e) => { e.preventDefault(); save.run(undefined); }}>
      <label className={labelClass}>{t('RoleForm.name')}<input value={label} onChange={(e) => setLabel(e.target.value)} className={inputClass} autoFocus /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          {t('RoleForm.category')}
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={inputClass}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label className={labelClass}>
          {t('RoleForm.department')}
          <select value={department} onChange={(e) => setDepartment(e.target.value)} className={inputClass}>
            <option value="">{t('RoleForm.none')}</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </label>
      </div>
      <p className="text-xs text-muted">{t('EditRoleForm.hint')}</p>
      {save.errors.length > 0 && <ul role="alert" className="list-disc ps-5 text-sm text-danger">{save.errors.map((m) => <li key={m}>{m}</li>)}</ul>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.pending}>{save.pending ? t('common:saving') : t('common:save')}</Button>
        <Button type="button" variant="ghost" onClick={() => onDone(null)}>{t('common:cancel')}</Button>
      </div>
    </form>
  );
}

/** Rename one department or category. */
function NameRow({ kind, id, label }: { kind: 'department' | 'category'; id: string; label: string }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const [value, setValue] = useState(label);
  const [saved, setSaved] = useState(false);
  const save = useAdminMutation(() => renameRoleGroup(viewer, kind, id, value), () => setSaved(true));
  return (
    <form className="flex flex-col gap-1 py-2" onSubmit={(e) => { e.preventDefault(); setSaved(false); save.run(undefined); }}>
      <div className="flex flex-wrap items-center gap-2">
        <input value={value} onChange={(e) => { setValue(e.target.value); setSaved(false); }} aria-label={kind === 'department' ? t('NameRow.departmentLabel', { label }) : t('NameRow.categoryLabel', { label })} className={inputClass} />
        <Button type="submit" variant="ghost" className="px-3 py-2" disabled={save.pending || value.trim() === label}>{t('NameRow.rename')}<span className="sr-only"> {label}</span></Button>
      </div>
      {save.errors.length > 0 && <p role="alert" className="text-xs text-danger">{save.errors[0]}</p>}
      {saved && <p role="status" className="text-xs text-tungsten">{t('NameRow.renamed')}</p>}
    </form>
  );
}

function GroupNames() {
  const { t } = useT('admin');
  return (
    <Card as="section" className="p-6">
      <h3 className="font-display text-2xl">{t('GroupNames.title')}</h3>
      <p className="mt-1 text-sm text-muted">{t('GroupNames.intro')}</p>
      <div className="mt-4 grid gap-6 sm:grid-cols-2">
        <div>
          <h4 className="label-caps text-muted">{t('GroupNames.departments')}</h4>
          {departments.map((d) => <NameRow key={d.id} kind="department" id={d.id} label={d.label} />)}
        </div>
        <div>
          <h4 className="label-caps text-muted">{t('GroupNames.categories')}</h4>
          {categories.map((c) => <NameRow key={c.id} kind="category" id={c.id} label={c.label} />)}
        </div>
      </div>
    </Card>
  );
}

type RoleRow = { role: ProfessionalRole; custom: boolean; holders: number };

/** A category's roles in department order; roles with no department go last under "Other". */
function groupByDepartment(rows: RoleRow[]) {
  const grouped = departments
    .map((d) => ({ id: d.id, label: d.label, rows: rows.filter((r) => r.role.department === d.id) }))
    .filter((g) => g.rows.length > 0);
  const rest = rows.filter((r) => !r.role.department || !departments.some((d) => d.id === r.role.department));
  if (!grouped.length) return [{ id: 'other', label: null as string | null, rows: rest }];
  return rest.length ? [...grouped, { id: 'other', label: t('admin:RolesPanel.other') as string | null, rows: rest }] : grouped;
}

const groupKey = (categoryId: string, groupId: string) => `${categoryId}:${groupId}`;

/** The role list: what members can choose for their profile. */
export function RolesPanel() {
  const { t } = useT('admin');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['admin-settings', account.id, version], queryFn: () => getAdminSettings(viewer), placeholderData: keepPreviousData });
  const toggle = useAdminMutation(({ roleId, retired }: { roleId: string; retired: boolean }) => setRoleRetired(viewer, roleId, retired));
  // Department lists start collapsed; a list opens when its header is pressed or a role is added to it.
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const flip = (key: string) => setOpen((s) => { const next = new Set(s); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const reveal = (role: ProfessionalRole) => {
    const dept = role.department && departments.some((d) => d.id === role.department) ? role.department : 'other';
    setOpen((s) => new Set(s).add(groupKey(role.categoryId, dept)));
  };
  if (!data) return <Skeleton className="h-64" />;

  const roleItem = ({ role, custom, holders }: RoleRow) => editing === role.id ? (
    <li key={role.id}><EditRoleForm role={role} onDone={(saved) => { setEditing(null); if (saved) reveal(saved); }} /></li>
  ) : (
    <li key={role.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
      <span className={role.active ? 'min-w-0 break-words' : 'min-w-0 break-words text-muted line-through decoration-muted/60'}>
        {role.label}
        {custom && <Pill tone="tungsten" className="ms-2">{t('RolesPanel.new')}</Pill>}
        {!role.active && <span className="ms-2 text-xs no-underline">{t('RolesPanel.retired')}</span>}
        <span className="block text-xs text-muted">{t('RolesPanel.holders', { count: holders, n: fmtNumber(holders) })}</span>
      </span>
      <span className="flex shrink-0 flex-wrap gap-1">
        <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => setEditing(role.id)} aria-label={t('RolesPanel.changeLabel', { label: role.label })}>{t('common:edit')}</Button>
        <Button type="button" variant="ghost" className="px-3 py-2" disabled={toggle.pending}
          onClick={() => toggle.run({ roleId: role.id, retired: role.active })}
          aria-label={role.active ? t('RolesPanel.retireLabel', { label: role.label }) : t('RolesPanel.restoreLabel', { label: role.label })}>
          {role.active ? t('RolesPanel.retire') : t('RolesPanel.restore')}
        </Button>
      </span>
    </li>
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl">{t('RolesPanel.title')}</h2>
        <p className="mt-1 text-sm text-muted">{t('RolesPanel.intro')}</p>
      </div>
      {toggle.errors.length > 0 && <p role="alert" className="text-sm text-danger">{toggle.errors[0]}</p>}
      <div className="grid items-start gap-4 xl:grid-cols-3">
        {categories.map((c) => {
          const groups = groupByDepartment(data.roles.filter((r) => r.role.categoryId === c.id));
          return (
            <Card as="section" key={c.id} className="p-5">
              <h3 id={`roles-${c.id}`} className="font-display text-2xl">{c.label}</h3>
              {groups.length === 1 && groups[0]!.label === null ? (
                <ul className="mt-3 divide-y divide-line">{groups[0]!.rows.map(roleItem)}</ul>
              ) : (
                <div className="mt-3 divide-y divide-line border-y border-line">
                  {groups.map((g) => {
                    const key = groupKey(c.id, g.id);
                    const expanded = open.has(key);
                    const listId = `roles-${c.id}-${g.id}`;
                    return (
                      <div key={g.id}>
                        <h4>
                          <button type="button" aria-expanded={expanded} aria-controls={listId} onClick={() => flip(key)}
                            className="flex w-full items-center justify-between gap-3 py-3 text-start text-sm font-semibold text-text hover:text-tungsten focus-visible:outline-2 focus-visible:outline-tungsten">
                            <span>{g.label}</span>
                            <span className="flex items-center gap-2 text-xs font-normal text-muted">
                              {t('RolesPanel.roleCount', { count: g.rows.length, n: fmtNumber(g.rows.length) })}
                              <Icon name="chevron" className={`size-4 transition-transform motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`} />
                            </span>
                          </button>
                        </h4>
                        <ul id={listId} hidden={!expanded} aria-label={t('RolesPanel.groupLabel', { group: g.label })} className="divide-y divide-line border-t border-line ps-3">
                          {g.rows.map(roleItem)}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          );
        })}
      </div>
      <AddRoleForm onAdded={reveal} />
      <GroupNames />
    </div>
  );
}
