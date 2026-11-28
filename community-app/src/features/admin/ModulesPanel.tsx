import { keepPreviousData, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useState, type ReactNode } from 'react';
import { MEMBER_SCORE_NAME } from '@/core/memberScore';
import { getAdminSettings, getModuleAccessRule, setCommunityModule, setModuleAccess, setSpaceModule } from '@/core/api';
import { ACTION_TIERS, ADMINS_ONLY_MODULES, adminsOnly, isAdminsOnly, isTieredModule, type AccessRule, type TieredModuleId } from '@/core/membership/moduleAccess';
import { TIERS } from '@/core/membership/tiers';
import type { CommunityModuleId, SpaceModuleId } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, Icon, Skeleton, Switch } from '@/design-system';
import { ALWAYS_IN_MENU, GROUP_SWITCH_IDS, groupSwitchId, MODULE_GROUPS } from '@/core/modules/groups';
import { useLayoutStore } from '@/core/layout';
import { removeDemoContent } from '@/core/demo';
import { isSuperAdmin } from '@/core/permissions';
import { useAdminMutation } from './useAdminMutation';
import { ruleWords, tierLabel } from './adminFormat';
import { fmtList, fmtNumber, useT } from '@/core/i18n';
import { LanguagesAdmin } from '@/features/languages/LanguagesAdmin';

type ModuleSetting = { id: CommunityModuleId; label: string; description: string; on: boolean };

/** Module switches: community-wide and per Space. Off hides a module; its data is kept. */
export function ModulesPanel() {
  const { t } = useT('admin');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['admin-settings', account.id, version], queryFn: () => getAdminSettings(viewer), placeholderData: keepPreviousData });
  const community = useAdminMutation(({ id, on }: { id: CommunityModuleId; on: boolean }) => setCommunityModule(viewer, id, on));
  const perSpace = useAdminMutation(({ spaceId, id, on }: { spaceId: string; id: SpaceModuleId; on: boolean }) => setSpaceModule(viewer, spaceId, id, on));

  if (!data) return <Skeleton className="h-64" />;
  const errors = [...community.errors, ...perSpace.errors];

  // Grouped menu (Joey, 2026-11-28): the switches in groups, each with a switch for the whole group (core/modules/groups.ts).
  const grouped = data.modules.find((m) => m.id === 'grouped_menu')?.on ?? false;
  /** One switch's row. `held`: its group is off, so the switch keeps its setting and can't be changed until the group is on. */
  const renderRow = (m: ModuleSetting, held = false) => {
    const label = t(`modules.${m.id}.label`, { defaultValue: m.label, name: MEMBER_SCORE_NAME });
    return (
      <li key={m.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 py-4">
        <div className={clsx('min-w-0 flex-1 break-words', held && 'opacity-60')}>
          <p className="font-medium">{label}</p>
          <p id={`mod-${m.id}`} className="mt-0.5 text-sm text-muted">{t(`modules.${m.id}.description`, { defaultValue: m.description, name: MEMBER_SCORE_NAME })}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <Switch checked={m.on} label={label} describedBy={`mod-${m.id}`} disabled={community.pending || held} onChange={(on) => community.run({ id: m.id, on })} />
        </div>
        {m.id === 'demo_content' && <RemoveDemo />}
        {m.id === 'languages' && m.on && <LanguagesAdmin />}
        {isTieredModule(m.id) ? <AccessControl id={m.id} label={label} /> : m.id === 'lab_applications' ? <p className="basis-full text-xs text-muted">{t('ModulesPanel.labApproval')}</p> : null}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-8">
      <Card as="section" className="p-6">
        <h2 className="font-display text-3xl">{t('ModulesPanel.communityTitle')}</h2>
        <p className="mt-1 text-sm text-muted">{t('ModulesPanel.communityIntro')}</p>
        {grouped ? (
          <GroupedModules modules={data.modules} renderRow={renderRow} pending={community.pending} onGroup={(id, on) => community.run({ id, on })} />
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {data.modules.filter((m) => !GROUP_SWITCH_IDS.includes(m.id)).map((m) => renderRow(m))}
          </ul>
        )}
      </Card>

      <Card as="section" className="p-6">
        <h2 className="font-display text-3xl">{t('ModulesPanel.perSpaceTitle')}</h2>
        <p className="mt-1 text-sm text-muted">{t('ModulesPanel.perSpaceIntro')}</p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[520px] text-start text-sm">
            <thead>
              <tr className="border-b border-line text-[11px] uppercase tracking-[0.14em] text-muted">
                <th scope="col" className="py-3 pe-4 font-semibold">{t('ModulesPanel.space')}</th>
                {data.spaces[0]?.modules.map((m) => <th key={m.id} scope="col" className="px-3 py-3 font-semibold">{t(`spaceModules.${m.id}.label`, { defaultValue: m.label })}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.spaces.map(({ space, modules }) => (
                <tr key={space.id} className="border-b border-line last:border-0">
                  <th scope="row" className="py-3 pe-4 font-medium">{space.name}</th>
                  {modules.map((m) => (
                    <td key={m.id} className="px-3 py-3">
                      <Switch checked={m.on} label={t('ModulesPanel.inSpace', { module: t(`spaceModules.${m.id}.label`, { defaultValue: m.label }), space: space.name })} disabled={perSpace.pending} onChange={(on) => perSpace.run({ spaceId: space.id, id: m.id, on })} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {errors.length > 0 && <p role="alert" className="text-sm text-danger">{errors[0]}</p>}
    </div>
  );
}

/**
 * Admin, Modules with the Grouped menu switch on (Joey, 2026-11-28, option B): Grouped menu itself first, then a card per
 * group with its own switch, folding open and shut (remembered in this browser). A group switched off holds its switches
 * as they are; a switch not yet in a group shows under More.
 */
function GroupedModules({ modules, renderRow, pending, onGroup }: {
  modules: ModuleSetting[]; renderRow: (m: ModuleSetting, held?: boolean) => ReactNode; pending: boolean; onGroup: (id: CommunityModuleId, on: boolean) => void;
}) {
  const { t } = useT('admin');
  const [find, setFind] = useState('');
  const openGroups = useLayoutStore((s) => s.openGroups);
  const setGroupOpen = useLayoutStore((s) => s.setGroupOpen);
  const byId = new Map(modules.map((m) => [m.id, m]));
  const inGroups = new Set<string>(MODULE_GROUPS.flatMap((g) => g.moduleIds));
  const rest = modules.filter((m) => m.id !== 'grouped_menu' && !GROUP_SWITCH_IDS.includes(m.id) && !inGroups.has(m.id));
  const sections = [
    ...MODULE_GROUPS.map((g) => ({ id: g.id, label: g.label, menuIds: g.menuIds, mods: g.moduleIds.map((id) => byId.get(id)).filter((m): m is ModuleSetting => Boolean(m)), switchId: groupSwitchId(g.id) as CommunityModuleId | null })),
    ...(rest.length ? [{ id: 'more', label: 'More', menuIds: [] as string[], mods: rest, switchId: null }] : []),
  ];
  const q = find.trim().toLowerCase();
  const matches = (m: ModuleSetting) => !q || [t(`modules.${m.id}.label`, { defaultValue: m.label, name: MEMBER_SCORE_NAME }), t(`modules.${m.id}.description`, { defaultValue: m.description, name: MEMBER_SCORE_NAME })]
    .some((s) => s.toLowerCase().includes(q));
  const page = (id: string) => t(`studio:Nav.${id}`, { defaultValue: id });
  const groupedMenu = byId.get('grouped_menu');
  const shown = sections.map((s) => ({ ...s, mods: s.mods.filter(matches) })).filter((s) => !q || s.mods.length > 0);
  return (
    <div className="mt-4 flex flex-col gap-3">
      {groupedMenu && <ul className="divide-y divide-line">{renderRow(groupedMenu)}</ul>}
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex h-9 min-w-0 flex-[1_1_14rem] items-center gap-2 rounded-lg border border-line bg-surface-2 px-2.5 text-sm focus-within:border-tungsten">
          <Icon name="search" className="size-4 shrink-0 text-muted" />
          <span className="sr-only">{t('ModulesPanel.grouped.find')}</span>
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('ModulesPanel.grouped.find')} className="min-w-0 flex-1 bg-transparent text-text placeholder:text-muted focus:outline-none" />
        </label>
        <button type="button" className="label-caps px-2 py-2 text-tungsten hover:underline" onClick={() => sections.forEach((s) => setGroupOpen(`admin-modules-${s.id}`, true))}>{t('ModulesPanel.grouped.openAll')}</button>
        <button type="button" className="label-caps px-2 py-2 text-tungsten hover:underline" onClick={() => sections.forEach((s) => setGroupOpen(`admin-modules-${s.id}`, false))}>{t('ModulesPanel.grouped.closeAll')}</button>
      </div>
      {shown.length === 0 && <p className="text-sm text-muted">{t('ModulesPanel.grouped.noMatch')}</p>}
      {shown.map((s) => {
        const groupOn = s.switchId ? (byId.get(s.switchId)?.on ?? true) : true;
        const all = sections.find((x) => x.id === s.id)!.mods;
        const open = Boolean(q) || (openGroups[`admin-modules-${s.id}`] ?? false);
        const name = t(`ModulesPanel.groups.${s.id}`, { defaultValue: s.label });
        const always = s.menuIds.filter((id) => ALWAYS_IN_MENU.includes(id)).map(page);
        const listId = `modules-group-${s.id}`;
        return (
          <section key={s.id} aria-label={name} className="rounded-xl border border-line bg-surface-2/40">
            <div className="flex flex-wrap items-center gap-3 px-4 py-3">
              <button type="button" aria-expanded={open} aria-controls={listId} onClick={() => setGroupOpen(`admin-modules-${s.id}`, !open)} className="flex min-w-0 flex-1 items-center gap-2.5 text-start">
                <Icon name="chevron" className={clsx('size-4 shrink-0 text-muted transition-transform duration-150', open ? '' : '-rotate-90 rtl:rotate-90')} />
                <span className="min-w-0 break-words">
                  <span className="font-medium">{name}</span>{' '}
                  <span className="text-sm text-muted">{groupOn ? t('ModulesPanel.grouped.count', { on: fmtNumber(all.filter((m) => m.on).length), total: fmtNumber(all.length) }) : t('ModulesPanel.grouped.off')}</span>
                  <span className="block text-xs text-muted">{s.menuIds.length ? t('ModulesPanel.grouped.menu', { pages: fmtList(s.menuIds.map(page)) }) : t('ModulesPanel.grouped.noMenu')}</span>
                </span>
              </button>
              {s.switchId && <Switch checked={groupOn} label={t('ModulesPanel.grouped.wholeGroup', { group: name })} disabled={pending} onChange={(on) => onGroup(s.switchId!, on)} />}
            </div>
            {open && (
              <ul id={listId} className="divide-y divide-line border-t border-line px-4">
                {!groupOn && <li className="py-3 text-xs text-muted">{t('ModulesPanel.grouped.held')}</li>}
                {always.length > 0 && !q && <li className="py-3 text-xs text-muted">{t('ModulesPanel.grouped.always', { pages: fmtList(always) })}</li>}
                {s.mods.map((m) => renderRow(m, !groupOn))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/**
 * Demo Content's clean-up (Joey, 2026-11-16): deletes every demo person, project, Space, event and casting call, then
 * switches the module off. Real members' posts, resources and casting calls inside demo items are kept and moved out
 * first; their chats with demo people, RSVPs to demo events, applications to demo casting calls and saves of demo
 * items go with them (code check H2). Super Admin only.
 */
function RemoveDemo() {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  const [done, setDone] = useState('');
  const n = (key: string, count: number | undefined) => t(`RemoveDemo.counts.${key}`, { count: count ?? 0, n: fmtNumber(count ?? 0) });
  const remove = useAdminMutation(() => removeDemoContent(viewer), (r) => setDone(
    t('RemoveDemo.removed', { people: n('people', r.people), projects: n('projects', r.projects), spaces: n('spaces', r.spaces), events: n('events', r.events), castingCalls: n('castingCalls', r.castingCalls) })
    + (r.keptPosts || r.keptResources || r.keptCastingCalls ? ` ${t('RemoveDemo.kept', { posts: n('posts', r.keptPosts), resources: n('resources', r.keptResources), castingCalls: n('castingCalls', r.keptCastingCalls) })}` : '')
    + (r.removedChats || r.removedRsvps || r.removedApplications ? ` ${t('RemoveDemo.removedWith', { chats: n('chats', r.removedChats), rsvps: n('rsvps', r.removedRsvps), applications: n('applications', r.removedApplications) })}` : '')));
  if (!isSuperAdmin(viewer)) return null;
  return (
    <div className="basis-full border border-line bg-surface-2 p-3 text-sm">
      <p className="text-muted">{t('RemoveDemo.intro')}</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button type="button" variant="danger" disabled={remove.pending}
          onClick={() => { if (window.confirm(t('RemoveDemo.confirm'))) remove.run(undefined); }}>{t('RemoveDemo.button')}</Button>
        {done && <p role="status" className="text-xs text-muted">{done}</p>}
        {remove.errors[0] && <p role="alert" className="text-xs text-danger">{remove.errors[0]}</p>}
      </div>
    </div>
  );
}

/** "Who can use it": a minimum tier or a pick of tiers, and what everyone else sees. */
function AccessControl({ id, label }: { id: TieredModuleId; label: string }) {
  const { t } = useT('admin');
  const { viewer } = useViewer();
  useSession((s) => s.storeVersion); // re-read after saves
  const saved = getModuleAccessRule(id);
  const [rule, setRule] = useState<AccessRule>(saved);
  // The saved rule can arrive after the panel opens (ModuleSync on the live site) or change after a save: show it.
  const savedKey = JSON.stringify(saved);
  useEffect(() => { setRule(JSON.parse(savedKey) as AccessRule); }, [savedKey]);
  const save = useAdminMutation((next: AccessRule) => setModuleAccess(viewer, id, next));
  const changed = JSON.stringify(rule) !== JSON.stringify(saved);
  const offersAdminsOnly = ADMINS_ONLY_MODULES.includes(id);
  const selectValue = rule.kind === 'min' ? rule.tier : offersAdminsOnly && isAdminsOnly(rule) ? 'admins' : 'pick';
  const pickId = `access-${id}`;
  return (
    <fieldset className="basis-full border border-line bg-surface-2 p-3">
      <legend className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('AccessControl.legend', { label })}</legend>
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1 text-xs text-muted" htmlFor={pickId}>{t('AccessControl.tiers')}
          <select id={pickId} value={selectValue} onChange={(e) => setRule(e.target.value === 'admins' ? adminsOnly(rule.below) : e.target.value === 'pick'
            ? { kind: 'pick', tiers: rule.kind === 'pick' && rule.tiers.length ? rule.tiers : TIERS.slice(TIERS.findIndex((t) => t.id === (rule.kind === 'min' ? rule.tier : 'community'))).map((t) => t.id), below: rule.below }
            : { kind: 'min', tier: e.target.value as AccessRule extends { tier: infer T } ? T : never, below: rule.below })}
            className="border border-line bg-surface px-2.5 py-2 text-sm text-text focus:border-tungsten focus:outline-none">
            {TIERS.map((x) => <option key={x.id} value={x.id}>{x.id === 'community' ? t('AccessControl.everyoneFree') : t('tierAndUp', { tier: tierLabel(x.id) })}</option>)}
            <option value="pick">{t('AccessControl.pick')}</option>
            {offersAdminsOnly && <option value="admins">{t('AccessControl.adminsOnly')}</option>}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">{t('AccessControl.everyoneElse')}
          <select value={rule.below} onChange={(e) => setRule({ ...rule, below: e.target.value as 'locked' | 'view' })}
            className="border border-line bg-surface px-2.5 py-2 text-sm text-text focus:border-tungsten focus:outline-none">
            <option value="locked">{selectValue === 'admins' ? t('AccessControl.locked') : t('AccessControl.lockedUpgrade')}</option>
            <option value="view">{t('AccessControl.view')}</option>
          </select>
        </label>
        <button type="button" disabled={!changed || save.pending} onClick={() => save.run(rule)} className="label-caps px-3 py-2 text-tungsten enabled:hover:underline disabled:text-muted">{save.pending ? t('common:saving') : t('common:save')}<span className="sr-only"> {t('AccessControl.saveWho', { label })}</span></button>
      </div>
      {rule.kind === 'pick' && selectValue !== 'admins' && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2" role="group" aria-label={t('AccessControl.tiersFor', { label })}>
          {TIERS.map((tier) => (
            <label key={tier.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--color-tungsten)]" checked={rule.tiers.includes(tier.id)}
                onChange={(e) => setRule({ ...rule, tiers: e.target.checked ? [...rule.tiers, tier.id] : rule.tiers.filter((x) => x !== tier.id) })} />
              {tierLabel(tier.id)}
            </label>
          ))}
        </div>
      )}
      <p className="mt-2 text-xs text-muted">{saved.below === 'view' ? t('AccessControl.nowView', { rule: ruleWords(saved) }) : t('AccessControl.nowLocked', { rule: ruleWords(saved) })}</p>
      {ACTION_TIERS[id]?.map((a) => (
        <p key={a.action} className="text-xs text-muted">{t('AccessControl.action', { action: t(`ModulesPanel.actions.${id}.${a.tier}`, { defaultValue: a.action }), tier: tierLabel(a.tier) })}</p>
      ))}
      {save.errors.length > 0 && <p role="alert" className="mt-1 text-xs text-danger">{save.errors[0]}</p>}
    </fieldset>
  );
}
