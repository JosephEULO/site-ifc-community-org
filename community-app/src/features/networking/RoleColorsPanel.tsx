/**
 * Admin, Role colors (Event Networking plan, phase 1; Joey, Nov 20): a color, code and pattern for each group of
 * roles, and which group each role belongs to. Used by the avatar outlines and the backstage passes. Super Admin only.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { adminStore } from '@/core/api/adminStore';
import { useViewer } from '@/core/auth/useViewer';
import { useSession } from '@/core/auth/session';
import { isSuperAdmin } from '@/core/permissions';
import { useT } from '@/core/i18n';
import { categories, departments, departmentText, categoryText, roles, roleText } from '@/core/taxonomy';
import {
  colorDistance, DEFAULT_SETTINGS, groupForRole, groupLabel, HEX, PATTERN_IDS, patternLabel, roleColorStore, ROLE_COLORS_EDITABLE,
  ruleSource, TOO_CLOSE, useRoleColorSettings, useRoleColorsOn, type RoleColorGroup, type RoleColorSettings,
} from '@/core/roleColors';
import { Button, Card, ErrorList, Notice } from '@/design-system';
import { inputClass, labelClass } from '@/features/admin/AdminDialog';
import { Swatch } from './Swatch';

const CODE = /^[A-Z0-9&]{1,4}$/;

export function validateRoleColors(s: RoleColorSettings, t: (k: string, o?: Record<string, unknown>) => string): string[] {
  const errors: string[] = [];
  const live = s.groups.filter((g) => !g.retired);
  for (const g of live) {
    if (!HEX.test(g.color)) errors.push(t('RoleColors.errColor', { group: groupLabel(g) }));
    if (!CODE.test(g.code)) errors.push(t('RoleColors.errCode', { group: groupLabel(g) }));
    if (g.custom && !g.label?.trim()) errors.push(t('RoleColors.errName'));
  }
  const codes = live.map((g) => g.code);
  if (new Set(codes).size !== codes.length) errors.push(t('RoleColors.errSameCode'));
  return errors;
}

/** Pairs of active groups whose colors are close enough to mix up at a dark venue. */
export function closePairs(groups: RoleColorGroup[]): { a: RoleColorGroup; b: RoleColorGroup; d: number }[] {
  const live = groups.filter((g) => !g.retired && HEX.test(g.color));
  const out: { a: RoleColorGroup; b: RoleColorGroup; d: number }[] = [];
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const d = colorDistance(live[i]!.color, live[j]!.color);
    if (d < TOO_CLOSE) out.push({ a: live[i]!, b: live[j]!, d });
  }
  return out.sort((x, y) => x.d - y.d);
}

export function RoleColorsPanel() {
  const { t } = useT('networking');
  const { viewer } = useViewer();
  const bump = useSession((s) => s.bumpStore);
  const saved = useRoleColorSettings();
  const on = useRoleColorsOn();
  const [draft, setDraft] = useState<RoleColorSettings>(saved);
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const pairs = useMemo(() => closePairs(draft.groups), [draft.groups]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const editable = ROLE_COLORS_EDITABLE;

  if (!isSuperAdmin(viewer)) return null;

  const setGroup = (id: string, patch: Partial<RoleColorGroup>) => {
    setDone(false);
    setDraft((d) => ({ ...d, groups: d.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)) }));
  };
  const addGroup = () => {
    setDone(false);
    setDraft((d) => ({ ...d, groups: [...d.groups, { id: `custom-${Date.now().toString(36)}`, color: '#8A8A8A', code: '', pattern: 'dots', label: '', custom: true }] }));
  };
  const setRoleGroup = (roleId: string, groupId: string) => {
    setDone(false);
    setDraft((d) => ({ ...d, rules: [...d.rules.filter((r) => !(r.kind === 'role' && r.value === roleId)), ...(groupId ? [{ kind: 'role' as const, value: roleId, groupId }] : [])] }));
  };
  const save = () => {
    const errs = validateRoleColors(draft, t);
    setErrors(errs);
    if (errs.length) return;
    roleColorStore.set(draft);
    adminStore.log({ actorId: viewer.member?.id ?? 'unknown', area: 'role', summary: 'Changed role colors', before: { groups: saved.groups.length, rules: saved.rules.length }, after: { groups: draft.groups.length, rules: draft.rules.length } });
    bump();
    setDone(true);
  };
  const reset = () => {
    roleColorStore.reset();
    setDraft(DEFAULT_SETTINGS);
    adminStore.log({ actorId: viewer.member?.id ?? 'unknown', area: 'role', summary: 'Put role colors back to the starting ten' });
    bump();
    setConfirmReset(false);
    setDone(true);
  };

  const activeRoles = roles.filter((r) => r.active);
  const roleGroups = [
    ...departments.map((d) => ({ key: d.id, title: departmentText(d), items: activeRoles.filter((r) => r.department === d.id) })),
    ...categories.map((c) => ({ key: `cat-${c.id}`, title: categoryText(c), items: activeRoles.filter((r) => !r.department && r.categoryId === c.id) })),
  ].filter((g) => g.items.length);
  const liveGroups = draft.groups.filter((g) => !g.retired);

  return (
    <div className="flex flex-col gap-6">
      <Card as="section" aria-labelledby="role-colors-h" className="p-6">
        <h2 id="role-colors-h" className="font-display text-3xl">{t('RoleColors.title')}</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">{t('RoleColors.intro')}</p>
        {!on && <p className="mt-3 text-sm">{t('RoleColors.off')} <Link to="/admin?tab=modules" className="text-tungsten hover:underline">{t('RoleColors.openModules')}</Link></p>}
        {!editable && <Notice className="mt-3">{t('RoleColors.liveReadOnly')}</Notice>}
        {pairs.length > 0 && (
          <div role="status" className="mt-4 border border-danger/50 p-3 text-sm">
            <p className="font-medium">{t('RoleColors.closeTitle')}</p>
            <ul className="mt-1 list-disc ps-5">
              {pairs.map(({ a, b, d }) => <li key={`${a.id}-${b.id}`}>{t('RoleColors.closePair', { a: groupLabel(a), b: groupLabel(b), d: d.toFixed(1) })}</li>)}
            </ul>
          </div>
        )}
        <ul className="mt-4 divide-y divide-line">
          {draft.groups.map((g) => (
            <li key={g.id} className={g.retired ? 'py-4 opacity-60' : 'py-4'}>
              <div className="flex flex-wrap items-end gap-3">
                <Swatch group={g} className="h-12 w-16 rounded" />
                <label className={`${labelClass} min-w-[10rem] flex-1`}>{t('RoleColors.name')}
                  <input id={`rc-name-${g.id}`} value={g.label ?? ''} placeholder={g.custom ? t('RoleColors.namePlaceholder') : groupLabel({ id: g.id })} disabled={!editable || g.retired} onChange={(e) => setGroup(g.id, { label: e.target.value })} className={inputClass} />
                </label>
                <label className={`${labelClass} w-24`}>{t('RoleColors.code')}
                  <input id={`rc-code-${g.id}`} value={g.code} maxLength={4} disabled={!editable || g.retired} onChange={(e) => setGroup(g.id, { code: e.target.value.toUpperCase() })} className={inputClass} />
                </label>
                <label className={`${labelClass} w-36`}>{t('RoleColors.color')}
                  <span className="flex gap-2">
                    <input id={`rc-picker-${g.id}`} type="color" value={HEX.test(g.color) ? g.color : '#8a8a8a'} disabled={!editable || g.retired} onChange={(e) => setGroup(g.id, { color: e.target.value.toUpperCase() })} className="h-10 w-12 shrink-0 cursor-pointer border border-line bg-surface-2" aria-label={t('RoleColors.pickColor', { group: groupLabel(g) })} />
                    <input id={`rc-hex-${g.id}`} value={g.color} disabled={!editable || g.retired} onChange={(e) => setGroup(g.id, { color: e.target.value })} className={inputClass} aria-label={t('RoleColors.hex', { group: groupLabel(g) })} />
                  </span>
                </label>
                <label className={`${labelClass} min-w-[8rem]`}>{t('RoleColors.glow')}
                  <input id={`rc-glow-${g.id}`} value={g.glow ?? ''} placeholder={g.custom ? '' : t(`groups.${g.id}.glow`)} disabled={!editable || g.retired} onChange={(e) => setGroup(g.id, { glow: e.target.value })} className={inputClass} />
                </label>
                <label className={`${labelClass} min-w-[8rem]`}>{t('RoleColors.pattern')}
                  <select id={`rc-pattern-${g.id}`} value={g.pattern} disabled={!editable || g.retired} onChange={(e) => setGroup(g.id, { pattern: e.target.value as RoleColorGroup['pattern'] })} className={inputClass}>
                    {PATTERN_IDS.map((p) => <option key={p} value={p}>{patternLabel(p)}</option>)}
                  </select>
                </label>
                {editable && (
                  <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => setGroup(g.id, { retired: !g.retired })}>
                    {g.retired ? t('RoleColors.bringBack') : t('RoleColors.retire')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
        {editable && (
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Button type="button" variant="secondary" onClick={addGroup}>{t('RoleColors.addGroup')}</Button>
          </div>
        )}
      </Card>

      <Card as="section" aria-labelledby="role-colors-roles-h" className="p-6">
        <h2 id="role-colors-roles-h" className="font-display text-3xl">{t('RoleColors.rolesTitle')}</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">{t('RoleColors.rolesIntro')}</p>
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          {roleGroups.map((rg) => (
            <section key={rg.key} aria-label={rg.title}>
              <h3 className="label-caps text-muted">{rg.title}</h3>
              <ul className="mt-2 divide-y divide-line">
                {rg.items.map((r) => {
                  const group = groupForRole(r.id, draft);
                  const source = ruleSource(r.id, draft);
                  const own = draft.rules.find((x) => x.kind === 'role' && x.value === r.id)?.groupId ?? '';
                  return (
                    <li key={r.id} className="flex flex-wrap items-center gap-3 py-2">
                      <Swatch group={group} className="h-6 w-8 rounded-sm" />
                      <span className="min-w-0 flex-1 break-words text-sm">
                        {roleText(r)}
                        <span className="block text-xs text-muted">{group ? t(`RoleColors.source.${source}`, { group: groupLabel(group) }) : t('RoleColors.noColorYet')}</span>
                      </span>
                      <select id={`rc-role-${r.id}`} value={own} disabled={!editable} onChange={(e) => setRoleGroup(r.id, e.target.value)} className={`${inputClass} w-auto max-w-[14rem]`} aria-label={t('RoleColors.roleGroup', { role: roleText(r) })}>
                        <option value="">{t('RoleColors.followGroup')}</option>
                        {liveGroups.map((g2) => <option key={g2.id} value={g2.id}>{groupLabel(g2)}</option>)}
                      </select>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </Card>

      {editable && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={save} disabled={!dirty}>{t('RoleColors.save')}</Button>
          <Button type="button" variant="ghost" onClick={() => { setDraft(saved); setErrors([]); }} disabled={!dirty}>{t('RoleColors.discard')}</Button>
          {confirmReset ? (
            <span className="flex flex-wrap items-center gap-2 text-sm">
              {t('RoleColors.resetConfirm')}
              <Button type="button" variant="danger" className="px-3 py-2" onClick={reset}>{t('RoleColors.resetYes')}</Button>
              <Button type="button" variant="ghost" className="px-3 py-2" onClick={() => setConfirmReset(false)}>{t('common:cancel')}</Button>
            </span>
          ) : (
            <Button type="button" variant="ghost" onClick={() => setConfirmReset(true)}>{t('RoleColors.reset')}</Button>
          )}
          {done && !dirty && <span role="status" className="text-sm text-muted">{t('RoleColors.saved')}</span>}
        </div>
      )}
      <ErrorList errors={errors} />
    </div>
  );
}
