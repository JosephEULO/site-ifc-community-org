import clsx from 'clsx';
import { useId, useMemo, useState } from 'react';
import { categories, departments, getCategory, getRole, MAX_ROLES, roleLabelFor, roles, type ProfessionalRole } from '@/core/taxonomy';
import type { RoleSelection } from '@/core/types';
import { Icon } from '@/design-system';
import { moveSlot, orderedIds, placeRole, removeAt, setDisplayLabel } from './selection';

const slotLabels = [
  { name: 'Primary role', hint: 'Required. Shown most prominently on your profile.' },
  { name: 'Secondary role', hint: 'Optional.' },
  { name: 'Third role', hint: 'Optional.' },
];

/**
 * Choose up to three distinct professional roles from any category: a required primary role
 * and two optional ones. Works fully by keyboard; reordering uses buttons, not drag-and-drop.
 */
export function RoleSlotPicker({ value, onChange, error }: { value: RoleSelection[]; onChange: (next: RoleSelection[]) => void; error?: string }) {
  const ids = orderedIds(value);
  const [categoryId, setCategoryId] = useState(categories[0]!.id);
  const [query, setQuery] = useState('');
  const [replacing, setReplacing] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const searchId = useId();
  const full = ids.length >= MAX_ROLES;

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    const active = roles.filter((r) => r.active);
    if (q) return active.filter((r) => [r.label, ...r.aliases].some((t) => t.toLowerCase().includes(q)));
    return active.filter((r) => r.categoryId === categoryId);
  }, [query, categoryId]);

  // Browsing a category groups its roles by crew department; search results stay one flat list.
  const groups = useMemo(() => {
    if (query.trim()) return [{ id: 'results', label: null as string | null, roles: options }];
    const grouped = departments
      .map((d) => ({ id: d.id, label: d.label as string | null, roles: options.filter((r) => r.department === d.id) }))
      .filter((g) => g.roles.length);
    const rest = options.filter((r) => !r.department || !departments.some((d) => d.id === r.department));
    if (!grouped.length) return [{ id: 'all', label: null, roles: rest }];
    return rest.length ? [...grouped, { id: 'other', label: 'Other roles', roles: rest }] : grouped;
  }, [options, query]);

  function commit(next: RoleSelection[], message: string) {
    onChange(next);
    setAnnouncement(message);
  }

  function pick(roleId: string) {
    const label = getRole(roleId)?.label ?? roleId;
    if (replacing !== null) {
      commit(placeRole(value, roleId, replacing), `${label} is now your ${slotLabels[replacing]!.name.toLowerCase()}.`);
      setReplacing(null);
      return;
    }
    if (full) return;
    commit(placeRole(value, roleId), `${label} added as your ${slotLabels[ids.length]!.name.toLowerCase()}.`);
  }

  return (
    <div className="flex flex-col gap-6">
      <div aria-live="polite" className="sr-only">{announcement}</div>

      <div>
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <p className="label-caps text-tungsten">Your roles</p>
          <p className="text-xs text-muted" aria-live="polite">{ids.length} of {MAX_ROLES} chosen</p>
        </div>
        <ol className="grid gap-3 md:grid-cols-3">
          {slotLabels.map((slot, i) => {
            const role = ids[i] ? getRole(ids[i]!) : undefined;
            const held = role ? value.find((s) => s.roleId === role.id) : undefined;
            const shown = held ? roleLabelFor(held) : role?.label;
            const category = role ? getCategory(role.categoryId) : undefined;
            const isReplacing = replacing === i;
            return (
              <li
                key={slot.name}
                className={clsx(
                  'flex min-h-36 flex-col border p-4 transition',
                  role ? 'border-line bg-surface' : 'border-dashed border-line',
                  i === 0 && role && 'border-tungsten/50',
                  isReplacing && 'border-tungsten ring-1 ring-tungsten',
                )}
              >
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">{slot.name}</p>
                {role ? (
                  <>
                    <p className={clsx('mt-2 font-display leading-tight', i === 0 ? 'text-3xl' : 'text-2xl')} style={{ color: category ? `var(${category.accentVar})` : undefined }}>
                      {shown}
                    </p>
                    <p className="text-xs text-muted">{category?.label}</p>
                    {role.displayLabels && role.displayLabels.length > 1 && (
                      <label className="mt-2 flex items-center gap-2 text-xs text-muted">
                        Show as
                        <select
                          value={shown}
                          onChange={(e) => commit(setDisplayLabel(value, role.id, e.target.value === role.label ? undefined : e.target.value), `Your profile will show ${e.target.value}.`)}
                          className="border border-line bg-surface-2 px-2 py-1 text-xs text-text focus:border-tungsten focus:outline-none"
                        >
                          {role.displayLabels.map((l) => <option key={l} value={l}>{l}</option>)}
                        </select>
                      </label>
                    )}
                    <div className="mt-auto flex flex-wrap gap-1 pt-3">
                      <SlotButton label={`Move ${role.label} up`} disabled={i === 0} onClick={() => commit(moveSlot(value, i, -1), `${role.label} moved up.`)}>↑</SlotButton>
                      <SlotButton label={`Move ${role.label} down`} disabled={i === ids.length - 1} onClick={() => commit(moveSlot(value, i, 1), `${role.label} moved down.`)}>↓</SlotButton>
                      <SlotButton label={isReplacing ? 'Cancel replacing' : `Replace ${role.label}`} pressed={isReplacing} onClick={() => setReplacing(isReplacing ? null : i)}>
                        {isReplacing ? 'Cancel' : 'Replace'}
                      </SlotButton>
                      <SlotButton label={`Remove ${role.label}`} onClick={() => { commit(removeAt(value, i), `${role.label} removed.`); setReplacing(null); }}>Remove</SlotButton>
                    </div>
                  </>
                ) : (
                  <p className="mt-2 text-sm text-muted">{i === ids.length ? 'Pick a role below.' : slot.hint}</p>
                )}
              </li>
            );
          })}
        </ol>
        {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      </div>

      <div className="border border-line bg-surface p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div role="group" aria-label="Browse by category" className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={!query && categoryId === c.id}
                onClick={() => { setCategoryId(c.id); setQuery(''); }}
                className={clsx('label-caps border px-4 py-2.5 transition', !query && categoryId === c.id ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-text')}
              >
                {c.label}
              </button>
            ))}
          </div>
          <label htmlFor={searchId} className="relative lg:w-72">
            <span className="sr-only">Search all roles</span>
            <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search all roles"
              className="w-full border border-line bg-surface-2 py-2.5 pl-9 pr-3 text-sm placeholder:text-muted/70 focus:border-tungsten focus:outline-none"
            />
          </label>
        </div>

        <p className="mt-4 text-xs text-muted">
          {replacing !== null
            ? `Choose a role to replace your ${slotLabels[replacing]!.name.toLowerCase()}.`
            : full
              ? 'You have chosen three roles. Replace or remove one to make a change.'
              : `Choosing your ${slotLabels[ids.length]!.name.toLowerCase()}. Roles can come from any category.`}
        </p>

        <div role="group" aria-label="Roles" className="mt-3 flex flex-col gap-5">
          {groups.map((group) => (
            <div key={group.id}>
              {group.label && <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{group.label}</h3>}
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label={group.label ? `${group.label} roles` : undefined}>
                {group.roles.map((role) => (
                  <RoleOption key={role.id} role={role} chosen={ids.includes(role.id)} disabled={ids.includes(role.id) || (full && replacing === null)} showMeta={Boolean(query)} onPick={pick} />
                ))}
              </ul>
            </div>
          ))}
          {options.length === 0 && <p className="text-sm text-muted">No roles match "{query}".</p>}
        </div>
      </div>
    </div>
  );
}

function RoleOption({ role, chosen, disabled, showMeta, onPick }: { role: ProfessionalRole; chosen: boolean; disabled: boolean; showMeta: boolean; onPick: (id: string) => void }) {
  const cat = getCategory(role.categoryId);
  const dept = departments.find((d) => d.id === role.department);
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onPick(role.id)}
        className={clsx(
          'flex w-full items-center justify-between gap-3 border px-3 py-2.5 text-left text-sm transition',
          chosen ? 'border-tungsten/40 bg-tungsten-soft text-tungsten' : 'border-line hover:border-tungsten hover:text-tungsten',
          disabled && !chosen && 'cursor-not-allowed opacity-40 hover:border-line hover:text-inherit',
        )}
      >
        <span>
          {role.label}
          {showMeta && <span className="block text-[11px] text-muted">{[cat?.label, dept?.label].filter(Boolean).join(' · ')}</span>}
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em]">{chosen ? 'Chosen' : 'Add'}</span>
      </button>
    </li>
  );
}

function SlotButton({ children, label, onClick, disabled, pressed }: { children: React.ReactNode; label: string; onClick: () => void; disabled?: boolean; pressed?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className="border border-line px-2 py-1 text-[11px] text-muted transition hover:border-tungsten hover:text-tungsten disabled:cursor-not-allowed disabled:opacity-30"
    >
      {children}
    </button>
  );
}
