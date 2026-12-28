import clsx from 'clsx';
import { useId, useMemo, useState } from 'react';
import { categories, categoryText, departments, departmentText, getCategory, getRole, MAX_ROLES, roleLabelFor, isRoleCategoryV2, roles, roleText, roleTitleText, rolesOfferedIn, showAsText, type ProfessionalRole } from '@/core/taxonomy';
import { useT } from '@/core/i18n';
import type { RoleSelection } from '@/core/types';
import { Icon } from '@/design-system';
import { moveSlot, orderedIds, placeRole, removeAt, setDisplayLabel } from './selection';

/** The three slots; their names and hints are in profiles.json (RoleSlotPicker.slots). */
const slotKeys = ['primary', 'secondary', 'third'] as const;

/**
 * Choose up to three distinct professional roles from any category: a required primary role
 * and two optional ones. Works fully by keyboard; reordering uses buttons, not drag-and-drop.
 */
export function RoleSlotPicker({ value, onChange, error }: { value: RoleSelection[]; onChange: (next: RoleSelection[]) => void; error?: string }) {
  const { t } = useT('profiles');
  const slotName = (i: number) => t(`RoleSlotPicker.slots.${slotKeys[i]}.name`);
  /** The slot's name inside a sentence ("your secondary role"). */
  const slotInSentence = (i: number) => t(`RoleSlotPicker.slots.${slotKeys[i]}.inSentence`);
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
    if (q) return active.filter((r) => [r.label, roleText(r), ...r.aliases].some((name) => name.toLowerCase().includes(q)));
    // A category's own roles, then any existing role linked into it (ROLES-002: Industry lists Casting Director).
    return rolesOfferedIn(categoryId);
  }, [query, categoryId]);

  // Browsing a category groups its roles by crew department; search results stay one flat list.
  const groups = useMemo(() => {
    if (query.trim()) return [{ id: 'results', label: null as string | null, roles: options }];
    // The ROLES-002 categories have no crew departments: one flat list (Industry's linked Casting Director included).
    if (isRoleCategoryV2(categoryId)) return [{ id: 'all', label: null as string | null, roles: options }];
    const grouped = departments
      .map((d) => ({ id: d.id, label: departmentText(d) as string | null, roles: options.filter((r) => r.department === d.id) }))
      .filter((g) => g.roles.length);
    const rest = options.filter((r) => !r.department || !departments.some((d) => d.id === r.department));
    if (!grouped.length) return [{ id: 'all', label: null, roles: rest }];
    return rest.length ? [...grouped, { id: 'other', label: t('RoleSlotPicker.other'), roles: rest }] : grouped;
  }, [options, query, categoryId, t]);

  function commit(next: RoleSelection[], message: string) {
    onChange(next);
    setAnnouncement(message);
  }

  function pick(roleId: string) {
    const role = getRole(roleId);
    const label = role ? roleText(role) : roleId;
    if (replacing !== null) {
      commit(placeRole(value, roleId, replacing), t('RoleSlotPicker.nowYour', { role: label, slot: slotInSentence(replacing) }));
      setReplacing(null);
      return;
    }
    if (full) return;
    commit(placeRole(value, roleId), t('RoleSlotPicker.addedAs', { role: label, slot: slotInSentence(ids.length) }));
  }

  return (
    <div className="flex flex-col gap-6">
      <div aria-live="polite" className="sr-only">{announcement}</div>

      <div>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
          <p className="label-caps text-tungsten">{t('RoleSlotPicker.yourRoles')}</p>
          <p className="text-xs text-muted" aria-live="polite">{t('RoleSlotPicker.chosenCount', { count: ids.length, max: MAX_ROLES })}</p>
        </div>
        <ol className="grid gap-3 md:grid-cols-3">
          {slotKeys.map((slot, i) => {
            const role = ids[i] ? getRole(ids[i]!) : undefined;
            const held = role ? value.find((s) => s.roleId === role.id) : undefined;
            // The stored title stays English (it is what is saved); what shows is in the language on screen.
            const shown = held ? roleLabelFor(held) : role?.label;
            const shownText = held ? roleTitleText(held) : role ? roleText(role) : undefined;
            const name = role ? roleText(role) : '';
            const category = role ? getCategory(role.categoryId) : undefined;
            const isReplacing = replacing === i;
            return (
              <li
                key={slot}
                className={clsx(
                  'flex min-h-36 flex-col border p-4 transition',
                  role ? 'border-line bg-surface' : 'border-dashed border-line',
                  i === 0 && role && 'border-tungsten/50',
                  isReplacing && 'border-tungsten ring-1 ring-tungsten',
                )}
              >
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">{slotName(i)}</p>
                {role ? (
                  <>
                    <p className={clsx('mt-2 font-display leading-tight', i === 0 ? 'text-3xl text-tungsten' : 'text-2xl text-text')}>
                      {shownText}
                    </p>
                    <p className="text-xs text-muted">{category ? categoryText(category) : null}</p>
                    {role.displayLabels && role.displayLabels.length > 1 && (
                      <label className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                        {t('RoleSlotPicker.showAs')}
                        <select
                          value={shown}
                          onChange={(e) => commit(setDisplayLabel(value, role.id, e.target.value === role.label ? undefined : e.target.value), t('RoleSlotPicker.willShow', { label: showAsText(role.id, e.target.value) }))}
                          className="border border-line bg-[var(--color-input)] px-2 py-1 text-xs text-text focus:border-tungsten focus:outline-none"
                        >
                          {role.displayLabels.map((l) => <option key={l} value={l}>{showAsText(role.id, l)}</option>)}
                        </select>
                      </label>
                    )}
                    <div className="mt-auto flex flex-wrap gap-1 pt-3">
                      <SlotButton label={t('RoleSlotPicker.moveUp', { role: name })} disabled={i === 0} onClick={() => commit(moveSlot(value, i, -1), t('RoleSlotPicker.movedUp', { role: name }))}>↑</SlotButton>
                      <SlotButton label={t('RoleSlotPicker.moveDown', { role: name })} disabled={i === ids.length - 1} onClick={() => commit(moveSlot(value, i, 1), t('RoleSlotPicker.movedDown', { role: name }))}>↓</SlotButton>
                      <SlotButton label={isReplacing ? t('RoleSlotPicker.cancelReplacing') : t('RoleSlotPicker.replaceRole', { role: name })} pressed={isReplacing} onClick={() => setReplacing(isReplacing ? null : i)}>
                        {isReplacing ? t('common:cancel') : t('RoleSlotPicker.replace')}
                      </SlotButton>
                      <SlotButton label={t('RoleSlotPicker.removeRole', { role: name })} onClick={() => { commit(removeAt(value, i), t('RoleSlotPicker.removed', { role: name })); setReplacing(null); }}>{t('common:remove')}</SlotButton>
                    </div>
                  </>
                ) : (
                  <p className="mt-2 text-sm text-muted">{i === ids.length ? t('RoleSlotPicker.pickBelow') : t(`RoleSlotPicker.slots.${slot}.hint`)}</p>
                )}
              </li>
            );
          })}
        </ol>
        {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      </div>

      <div className="border border-line bg-surface p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div role="group" aria-label={t('RoleSlotPicker.browseByCategory')} className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={!query && categoryId === c.id}
                onClick={() => { setCategoryId(c.id); setQuery(''); }}
                className={clsx('label-caps border px-4 py-2.5 transition', !query && categoryId === c.id ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-text')}
              >
                {categoryText(c)}
              </button>
            ))}
          </div>
          <label htmlFor={searchId} className="relative lg:w-72">
            <span className="sr-only">{t('RoleSlotPicker.searchAll')}</span>
            <Icon name="search" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('RoleSlotPicker.searchAll')}
              className="w-full border border-line bg-[var(--color-input)] py-2.5 ps-9 pe-3 text-sm placeholder:text-muted focus:border-tungsten focus:outline-none"
            />
          </label>
        </div>

        <p className="mt-4 text-xs text-muted">
          {replacing !== null
            ? t('RoleSlotPicker.chooseToReplace', { slot: slotInSentence(replacing) })
            : full
              ? t('RoleSlotPicker.full')
              : t('RoleSlotPicker.choosing', { slot: slotInSentence(ids.length) })}
        </p>

        <div role="group" aria-label={t('RoleSlotPicker.roles')} className="mt-3 flex flex-col gap-5">
          {groups.map((group) => (
            <div key={group.id}>
              {group.label && <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">{group.label}</h3>}
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label={group.label ? t('RoleSlotPicker.groupRoles', { group: group.label }) : undefined}>
                {group.roles.map((role) => (
                  <RoleOption key={role.id} role={role} chosen={ids.includes(role.id)} disabled={ids.includes(role.id) || (full && replacing === null)} showMeta={Boolean(query)} onPick={pick} />
                ))}
              </ul>
            </div>
          ))}
          {options.length === 0 && <p className="text-sm text-muted">{t('RoleSlotPicker.noMatch', { query })}</p>}
        </div>
      </div>
    </div>
  );
}

function RoleOption({ role, chosen, disabled, showMeta, onPick }: { role: ProfessionalRole; chosen: boolean; disabled: boolean; showMeta: boolean; onPick: (id: string) => void }) {
  const { t } = useT('profiles');
  const cat = getCategory(role.categoryId);
  const dept = departments.find((d) => d.id === role.department);
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onPick(role.id)}
        className={clsx(
          'flex w-full items-center justify-between gap-3 border px-3 py-2.5 text-start text-sm transition',
          chosen ? 'border-tungsten/40 bg-tungsten-soft text-tungsten' : 'border-line hover:border-tungsten hover:text-tungsten',
          disabled && !chosen && 'cursor-not-allowed opacity-40 hover:border-line hover:text-inherit',
        )}
      >
        <span className="min-w-0 break-words">
          {roleText(role)}
          {showMeta && <span className="block text-[11px] text-muted">{[cat ? categoryText(cat) : '', dept ? departmentText(dept) : ''].filter(Boolean).join(' · ')}</span>}
        </span>
        <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.14em]">{chosen ? t('RoleSlotPicker.chosen') : t('common:add')}</span>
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
