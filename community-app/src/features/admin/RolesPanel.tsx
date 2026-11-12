import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ProfessionalRole } from '@/core/taxonomy';
import { addRole, getAdminSettings, setRoleRetired } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { categories, departments, portfolioSections } from '@/core/taxonomy';
import { Button, Card, Icon, Pill, Skeleton } from '@/design-system';
import { useAdminMutation } from './useAdminMutation';

const inputClass = 'w-full border border-line bg-surface-2 px-3 py-2.5 text-sm text-text focus:border-tungsten focus:outline-none';
const labelClass = 'flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted';

function AddRoleForm({ onAdded }: { onAdded: (role: ProfessionalRole) => void }) {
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
      <h3 className="font-display text-2xl">Add a role</h3>
      <p className="mt-1 text-sm text-muted">New roles appear right away in the role picker, the directory filters and search.</p>
      <form className="mt-4 grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setAdded(null); add.run(undefined); }}>
        <label className={labelClass}>Role name<input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Armorer" className={inputClass} /></label>
        <label className={labelClass}>
          Category
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={inputClass}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label className={labelClass}>
          Department
          <select value={department} onChange={(e) => setDepartment(e.target.value)} className={inputClass}>
            <option value="">None</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </label>
        <label className={`${labelClass} sm:col-span-2`}>Other names people search for (comma separated)<input value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="weapons master, prop weapons" className={inputClass} /></label>
        <fieldset className="sm:col-span-2">
          <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Portfolio sections for this role</legend>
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
        {add.errors.length > 0 && <ul role="alert" className="list-disc pl-5 text-sm text-danger sm:col-span-2">{add.errors.map((m) => <li key={m}>{m}</li>)}</ul>}
        {added && <p role="status" className="text-sm text-tungsten sm:col-span-2">Added {added}.</p>}
        <Button type="submit" disabled={add.pending} className="self-start">{add.pending ? 'Adding…' : 'Add role'}</Button>
      </form>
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
  return rest.length ? [...grouped, { id: 'other', label: 'Other' as string | null, rows: rest }] : grouped;
}

const groupKey = (categoryId: string, groupId: string) => `${categoryId}:${groupId}`;

/** The role list: what members can choose for their profile. */
export function RolesPanel() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['admin-settings', account.id, version], queryFn: () => getAdminSettings(viewer), placeholderData: keepPreviousData });
  const toggle = useAdminMutation(({ roleId, retired }: { roleId: string; retired: boolean }) => setRoleRetired(viewer, roleId, retired));
  // Department lists start collapsed; a list opens when its header is pressed or a role is added to it.
  const [open, setOpen] = useState<Set<string>>(new Set());
  const flip = (key: string) => setOpen((s) => { const next = new Set(s); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const reveal = (role: ProfessionalRole) => {
    const dept = role.department && departments.some((d) => d.id === role.department) ? role.department : 'other';
    setOpen((s) => new Set(s).add(groupKey(role.categoryId, dept)));
  };
  if (!data) return <Skeleton className="h-64" />;

  const roleItem = ({ role, custom, holders }: RoleRow) => (
    <li key={role.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
      <span className={role.active ? '' : 'text-muted line-through decoration-muted/60'}>
        {role.label}
        {custom && <Pill tone="tungsten" className="ml-2">New</Pill>}
        {!role.active && <span className="ml-2 text-xs no-underline">retired</span>}
        <span className="block text-xs text-muted">{holders} {holders === 1 ? 'member' : 'members'}</span>
      </span>
      <Button type="button" variant="ghost" className="px-3 py-2" disabled={toggle.pending}
        onClick={() => toggle.run({ roleId: role.id, retired: role.active })}
        aria-label={`${role.active ? 'Retire' : 'Restore'} ${role.label}`}>
        {role.active ? 'Retire' : 'Restore'}
      </Button>
    </li>
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl">Roles</h2>
        <p className="mt-1 text-sm text-muted">The roles members pick for their profile, in the three categories, grouped by department. Open a department to see its roles. Retiring a role stops new members choosing it; anyone who already has it keeps it.</p>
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
                            className="flex w-full items-center justify-between gap-3 py-3 text-left text-sm font-semibold text-text hover:text-tungsten focus-visible:outline-2 focus-visible:outline-tungsten">
                            <span>{g.label}</span>
                            <span className="flex items-center gap-2 text-xs font-normal text-muted">
                              {g.rows.length} {g.rows.length === 1 ? 'role' : 'roles'}
                              <Icon name="chevron" className={`size-4 transition-transform motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`} />
                            </span>
                          </button>
                        </h4>
                        <ul id={listId} hidden={!expanded} aria-label={`${g.label} roles`} className="divide-y divide-line border-t border-line pl-3">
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
    </div>
  );
}
