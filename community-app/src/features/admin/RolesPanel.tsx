import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { addRole, getAdminSettings, setRoleRetired } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { categories, departments, portfolioSections } from '@/core/taxonomy';
import { Button, Card, Pill, Skeleton } from '@/design-system';
import { useAdminMutation } from './useAdminMutation';

const inputClass = 'w-full border border-line bg-surface-2 px-3 py-2.5 text-sm text-text focus:border-tungsten focus:outline-none';
const labelClass = 'flex flex-col gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted';

function AddRoleForm() {
  const { viewer } = useViewer();
  const [label, setLabel] = useState('');
  const [categoryId, setCategoryId] = useState(categories[2]!.id);
  const [department, setDepartment] = useState('');
  const [aliases, setAliases] = useState('');
  const [sections, setSections] = useState<string[]>([]);
  const [added, setAdded] = useState<string | null>(null);
  const add = useAdminMutation(() => addRole(viewer, { label, categoryId, department, aliases, portfolioSections: sections }), (role) => {
    setAdded(role.label);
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

/** The role list: what members can choose for their profile. */
export function RolesPanel() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['admin-settings', account.id, version], queryFn: () => getAdminSettings(viewer), placeholderData: keepPreviousData });
  const toggle = useAdminMutation(({ roleId, retired }: { roleId: string; retired: boolean }) => setRoleRetired(viewer, roleId, retired));
  if (!data) return <Skeleton className="h-64" />;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl">Roles</h2>
        <p className="mt-1 text-sm text-muted">The roles members pick for their profile, in the three categories, with crew roles grouped by department. Retiring a role stops new members choosing it; anyone who already has it keeps it.</p>
      </div>
      {toggle.errors.length > 0 && <p role="alert" className="text-sm text-danger">{toggle.errors[0]}</p>}
      <div className="grid gap-4 xl:grid-cols-3">
        {categories.map((c) => (
          <Card as="section" key={c.id} className="p-5">
            <h3 className="font-display text-2xl">{c.label}</h3>
            <ul className="mt-3 divide-y divide-line">
              {data.roles.filter((r) => r.role.categoryId === c.id).map(({ role, custom, holders }) => (
                <li key={role.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className={role.active ? '' : 'text-muted line-through decoration-muted/60'}>
                    {role.label}
                    {custom && <Pill tone="tungsten" className="ml-2">New</Pill>}
                    {!role.active && <span className="ml-2 text-xs no-underline">retired</span>}
                    <span className="block text-xs text-muted">{[departments.find((d) => d.id === role.department)?.label, `${holders} ${holders === 1 ? 'member' : 'members'}`].filter(Boolean).join(' · ')}</span>
                  </span>
                  <Button type="button" variant="ghost" className="px-3 py-2" disabled={toggle.pending}
                    onClick={() => toggle.run({ roleId: role.id, retired: role.active })}
                    aria-label={`${role.active ? 'Retire' : 'Restore'} ${role.label}`}>
                    {role.active ? 'Retire' : 'Restore'}
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
      <AddRoleForm />
    </div>
  );
}
