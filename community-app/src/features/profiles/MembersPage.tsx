import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useDeferredValue, useEffect, useId, useState } from 'react';
import { useSearchParams } from 'react-router';
import { getMembers } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { SKILL_GROUPS } from '@/core/profile/skills';
import { categories, categoryText, departments, departmentText, groupPartText, groupText, roles, rolesOfferedIn, roleText } from '@/core/taxonomy';
import { groupRoleIds, MEMBER_GROUPS, memberGroup } from '@/core/taxonomy/groups';
import { EmptyState, Icon, PageHeader, Reveal, Skeleton } from '@/design-system';
import { ProfileCard } from './ProfileCard';
import { useT } from '@/core/i18n';

export function MembersPage() {
  const { t } = useT('profiles');
  const { viewer, account } = useViewer();
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [roleId, setRoleId] = useState<string | null>(null);
  const [departmentId, setDepartmentId] = useState<string | null>(null);
  const [primaryOnly, setPrimaryOnly] = useState(false);
  const [skill, setSkill] = useState('');
  // A role link ("Director" under someone's name) opens the directory filtered to that role.
  const [params, setParams] = useSearchParams();
  const roleParam = params.get('role');
  // A people group from Discover or the menu (Joey, 2026-11-16): ?group=above-the-line, and &part=writers for one part.
  const group = memberGroup(params.get('group'));
  const partId = group?.parts.find((p) => p.id === params.get('part'))?.id ?? null;
  const groupRoles = group ? groupRoleIds(group.id, partId) : null;
  const chooseGroup = (id: string | null, part?: string | null) => {
    const next = new URLSearchParams(params);
    next.delete('role');
    if (id) next.set('group', id); else next.delete('group');
    if (id && part) next.set('part', part); else next.delete('part');
    setCategoryId(null); setDepartmentId(null); setRoleId(null);
    setParams(next, { replace: true });
  };
  // A skill on someone's profile opens the directory filtered to that skill (Joey, 2026-11-15).
  const skillParam = params.get('skill');
  useEffect(() => { if (skillParam) setSkill(skillParam); }, [skillParam]);
  useEffect(() => {
    const role = roles.find((r) => r.id === roleParam);
    if (!role) return;
    setQuery('');
    setCategoryId(role.categoryId);
    setDepartmentId(null);
    setRoleId(role.id);
    setPrimaryOnly(false);
  }, [roleParam]);
  const deferred = useDeferredValue(query);
  const deferredSkill = useDeferredValue(skill);
  const skillInputId = useId();
  const version = useSession((s) => s.storeVersion);
  const roleSelectId = useId();
  const departmentSelectId = useId();
  const filters = { query: deferred, categoryId, departmentId, roleId, primaryOnly, skill: deferredSkill.trim() || null, roleIds: groupRoles };
  const { data, isLoading } = useQuery({ queryKey: ['members', filters, version, account.id], queryFn: () => getMembers(filters, viewer) });
  // A category's roles, with any existing role linked into it (ROLES-002: Industry lists Casting Director).
  const inCategory = categoryId ? rolesOfferedIn(categoryId) : roles.filter((r) => r.active);
  const departmentOptions = departments.filter((d) => inCategory.some((r) => r.department === d.id));
  const roleOptions = inCategory.filter((r) => !departmentId || r.department === departmentId);
  const results = data ?? [];

  return (
    <div>
      <PageHeader eyebrow={t('MembersPage.eyebrow')} title={t('common:members')}>
        {t('MembersPage.intro')}
      </PageHeader>

      <div role="group" aria-label={t('MembersPage.groupsLabel')} className="mb-3 flex flex-wrap gap-2">
        {[{ id: null, label: t('MembersPage.allMembers') }, ...MEMBER_GROUPS.map((g) => ({ id: g.id, label: groupText(g) }))].map((g) => (
          <button
            key={g.id ?? 'all'}
            type="button"
            aria-pressed={(group?.id ?? null) === g.id}
            onClick={() => chooseGroup(g.id)}
            className={clsx('rounded-full border px-4 py-2 text-sm transition', (group?.id ?? null) === g.id ? 'border-tungsten bg-tungsten font-semibold text-ink' : 'border-line text-muted hover:text-text')}
          >
            {g.label}
          </button>
        ))}
      </div>
      {group && (
        <div role="group" aria-label={t('MembersPage.partsOf', { group: groupText(group) })} className="mb-4 flex flex-wrap gap-2">
          {[{ id: null as string | null, label: t('MembersPage.allOf', { group: groupText(group) }) }, ...group.parts.map((p) => ({ id: p.id as string | null, label: groupPartText(group.id, p) }))].map((p) => (
            <button
              key={p.id ?? 'all'}
              type="button"
              aria-pressed={partId === p.id}
              onClick={() => chooseGroup(group.id, p.id)}
              className={clsx('label-caps border px-3 py-2 transition', partId === p.id ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-text')}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <label className="relative flex-1">
          <span className="sr-only">{t('MembersPage.searchLabel')}</span>
          <Icon name="search" className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('MembersPage.searchPlaceholder')}
            className="w-full border border-line bg-surface py-3.5 ps-11 pe-4 text-sm placeholder:text-muted focus:border-tungsten focus:outline-none"
          />
        </label>
        <div role="group" aria-label={t('MembersPage.filterCategory')} className="flex flex-wrap gap-2">
          {[{ id: null, label: t('common:all') }, ...categories.map((c) => ({ id: c.id, label: categoryText(c) }))].map((c) => (
            <button
              key={c.id ?? 'all'}
              type="button"
              aria-pressed={categoryId === c.id}
              onClick={() => { setCategoryId(c.id); setRoleId(null); setDepartmentId(null); }}
              className={clsx('label-caps border px-4 py-3 transition', categoryId === c.id ? 'border-tungsten bg-tungsten-soft text-tungsten' : 'border-line text-muted hover:text-text')}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        {departmentOptions.length > 0 && (
          <>
            <label htmlFor={departmentSelectId} className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('MembersPage.department')}</label>
            <select
              id={departmentSelectId}
              value={departmentId ?? ''}
              onChange={(e) => { setDepartmentId(e.target.value || null); setRoleId(null); }}
              className="border border-line bg-surface px-3 py-2.5 text-sm focus:border-tungsten focus:outline-none sm:w-auto sm:min-w-56 sm:max-w-full"
            >
              <option value="">{t('MembersPage.anyDepartment')}</option>
              {departmentOptions.map((d) => <option key={d.id} value={d.id}>{departmentText(d)}</option>)}
            </select>
          </>
        )}
        <label htmlFor={roleSelectId} className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('MembersPage.role')}</label>
        <select
          id={roleSelectId}
          value={roleId ?? ''}
          onChange={(e) => setRoleId(e.target.value || null)}
          className="border border-line bg-surface px-3 py-2.5 text-sm focus:border-tungsten focus:outline-none sm:w-auto sm:min-w-64 sm:max-w-full"
        >
          <option value="">{t('MembersPage.anyRole')}</option>
          {roleOptions.map((r) => <option key={r.id} value={r.id}>{roleText(r)}</option>)}
        </select>
        <label htmlFor={skillInputId} className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('MembersPage.skill')}</label>
        <input
          id={skillInputId}
          type="search"
          list={`${skillInputId}-list`}
          value={skill}
          onChange={(e) => setSkill(e.target.value)}
          placeholder={t('MembersPage.anySkill')}
          className="border border-line bg-surface px-3 py-2.5 text-sm focus:border-tungsten focus:outline-none sm:w-48"
        />
        <datalist id={`${skillInputId}-list`}>
          {SKILL_GROUPS.flatMap((g) => g.skills).map((s) => <option key={s} value={s} />)}
        </datalist>
        <label className="flex items-center gap-2 text-sm text-muted sm:ms-4">
          <input type="checkbox" checked={primaryOnly} onChange={(e) => setPrimaryOnly(e.target.checked)} className="size-4 shrink-0 accent-[var(--color-tungsten)]" />
          {t('MembersPage.primaryOnly')}
        </label>
      </div>

      <p className="mb-4 text-xs text-muted" aria-live="polite">
        {isLoading ? t('MembersPage.searching') : t('MembersPage.count', { count: results.length })}
        {!primaryOnly && (categoryId || departmentId || roleId || query || group) ? ` · ${t('MembersPage.matchingAny')}` : ''}
      </p>

      <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {isLoading && [0, 1, 2].map((i) => <li key={i}><Skeleton className="h-60" /></li>)}
        {results.map((m, i) => (
          <li key={m.id}><Reveal index={i} className="h-full"><ProfileCard member={m} /></Reveal></li>
        ))}
      </ul>
      {!isLoading && results.length === 0 && <EmptyState title={t('MembersPage.emptyTitle')}>{t('MembersPage.emptyBody')}</EmptyState>}
    </div>
  );
}
