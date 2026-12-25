import { keepPreviousData, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { MEMBER_SCORE_NAME } from '@/core/memberScore';
import { getAdminSettings, getModuleAccessRule, isModuleOn, setCommunityModule, setModuleAccess, setSpaceModule } from '@/core/api';
import { ACTION_TIERS, ADMINS_ONLY_MODULES, adminsOnly, isAccessModule, isAdminsOnly, isTieredModule, type AccessModuleId, type AccessRule } from '@/core/membership/moduleAccess';
import { TIERS } from '@/core/membership/tiers';
import { isRoomFeature, type CommunityModuleId, type SpaceModuleId } from '@/core/api/adminStore';
import type { Space } from '@/core/types';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Avatar, Button, Card, Icon, Skeleton, Switch } from '@/design-system';
import { roomPicture } from '@/features/spaces/RoomAvatar';
import { ALWAYS_IN_MENU, GROUP_SWITCH_IDS, groupSwitchId, MODULE_GROUPS } from '@/core/modules/groups';
import { useLayoutStore } from '@/core/layout';
import { removeDemoContent } from '@/core/demo';
import { isSuperAdmin } from '@/core/permissions';
import { useAdminMutation } from './useAdminMutation';
import { ruleWords, tierLabel } from './adminFormat';
import { fmtList, fmtNumber, useT } from '@/core/i18n';
import { LanguagesAdmin } from '@/features/languages/LanguagesAdmin';
import { SweatEquityLinkSetting } from '@/features/projects/SweatEquityLinkSetting';
import { LevelsCard } from './LevelsCard';
import { LevelsEditor } from './LevelsEditor';
import { LevelView, NotOnView, RecentView, StatusView, ViewByToggle, nestedRows, notOnList, useModuleWords, useModulesView, type RenderRow } from './ModulesViews';

type ModuleSetting = { id: CommunityModuleId; label: string; description: string; on: boolean };

/** Module switches: community-wide and per Space. Off hides a module; its data is kept. */
export function ModulesPanel() {
  const { t } = useT('admin');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['admin-settings', account.id, version], queryFn: () => getAdminSettings(viewer), placeholderData: keepPreviousData });
  const community = useAdminMutation(({ id, on }: { id: CommunityModuleId; on: boolean }) => setCommunityModule(viewer, id, on));
  const perSpace = useAdminMutation(({ spaceId, id, on }: { spaceId: string; id: SpaceModuleId; on: boolean }) => setSpaceModule(viewer, spaceId, id, on));
  const [view, setView] = useModulesView(account.id);
  const words = useModuleWords();

  if (!data) return <Skeleton className="h-64" />;
  const errors = [...community.errors, ...perSpace.errors];
  const plusOn = data.modules.find((m) => m.id === 'collective_plus')?.on ?? false;

  // Grouped menu (Joey, 2026-11-28): the switches in groups, each with a switch for the whole group (core/modules/groups.ts).
  const grouped = data.modules.find((m) => m.id === 'grouped_menu')?.on ?? false;
  /** One switch's row. `held`: its group is off, so the switch keeps its setting and can't be changed until the group is on. */
  const renderRow = (m: ModuleSetting, held = false, extra?: ReactNode) => {
    const label = t(`modules.${m.id}.label`, { defaultValue: m.label, name: MEMBER_SCORE_NAME });
    return (
      <li key={m.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 py-4">
        <div className={clsx('min-w-0 flex-1 break-words', held && 'opacity-60')}>
          <p className="font-medium">{label}{extra}</p>
          <p id={`mod-${m.id}`} className="mt-0.5 text-sm text-muted">{t(`modules.${m.id}.description`, { defaultValue: m.description, name: MEMBER_SCORE_NAME })}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <Switch checked={m.on} label={label} describedBy={`mod-${m.id}`} disabled={community.pending || held} onChange={(on) => community.run({ id: m.id, on })} />
        </div>
        {m.id === 'demo_content' && <RemoveDemo />}
        {m.id === 'languages' && m.on && <LanguagesAdmin />}
        {m.id === 'project_details' && m.on && isSuperAdmin(viewer) && <SweatEquityLinkSetting />}
        {isAccessModule(m.id) ? <AccessControl id={m.id} label={label} /> : m.id === 'lab_applications' ? <p className="basis-full text-xs text-muted">{t('ModulesPanel.labApproval')}</p> : null}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-8">
      {isModuleOn('member_levels_editor') ? <LevelsEditor plusOn={plusOn} /> : <LevelsCard plusOn={plusOn} />}
      <Card as="section" className="p-6">
        <h2 className="font-display text-3xl">{t('ModulesPanel.communityTitle')}</h2>
        <p className="mt-1 text-sm text-muted">{t('ModulesPanel.communityIntro')}</p>
        <ViewByToggle view={view} onChange={setView} notOnCount={notOnList(data.modules, undefined).length} />
        {view === 'level' ? <LevelView modules={data.modules} renderRow={renderRow} />
          : view === 'status' ? <StatusView modules={data.modules} renderRow={renderRow} />
          : view === 'notOn' ? <NotOnView viewer={viewer} modules={data.modules} pending={community.pending} onTurnOn={(id) => community.run({ id, on: true })} />
          : view === 'recent' ? <RecentView viewer={viewer} modules={data.modules} pending={community.pending} onUndo={(id, on) => community.run({ id, on })} />
          : grouped ? (
          <GroupedModules modules={data.modules} renderRow={renderRow} pending={community.pending} onGroup={(id, on) => community.run({ id, on })} />
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {nestedRows(data.modules.filter((m) => !GROUP_SWITCH_IDS.includes(m.id)), data.modules, renderRow, words.label, { offNote: words.offNote })}
          </ul>
        )}
      </Card>

      <PerRoomSwitches spaces={data.spaces} pending={perSpace.pending} onChange={(spaceId, id, on) => perSpace.run({ spaceId, id, on })} />
      {errors.length > 0 && <p role="alert" className="text-sm text-danger">{errors[0]}</p>}
    </div>
  );
}

type RoomSwitches = { space: Space; modules: { id: SpaceModuleId; label: string; on: boolean }[] };

/**
 * Admin, Modules, Per Room (Joey, 2026-11-28: "make this look better"). Looks only: the same switches doing the same thing.
 * Room names sit on the left with the Room's picture and how many of its parts are on; the switches sit centred under
 * evenly spaced headings. On a phone or narrow window each Room becomes its own block with a label beside each switch. Every switch keeps
 * its full spoken name ("Events in Lounge"), so the visible headings are hidden from screen readers.
 */
function PerRoomSwitches({ spaces, pending, onChange }: {
  spaces: RoomSwitches[]; pending: boolean; onChange: (spaceId: string, id: SpaceModuleId, on: boolean) => void;
}) {
  const { t } = useT('admin');
  // Twelve switches don't fit one row, so the table shows one group at a time: the Room's core parts, or the Room
  // features (Joey, Nov 29, 2026), each off until switched on.
  const [group, setGroup] = useState<'core' | 'features'>('core');
  const inGroup = (id: SpaceModuleId) => isRoomFeature(id) === (group === 'features');
  const hasFeatures = (spaces[0]?.modules ?? []).some((m) => isRoomFeature(m.id));
  const columns = (spaces[0]?.modules ?? []).filter((m) => inGroup(m.id));
  const label = (m: { id: SpaceModuleId; label: string }) => t(`spaceModules.${m.id}.label`, { defaultValue: m.label });
  const count = (on: number, total: number) => t('ModulesPanel.grouped.count', { on: fmtNumber(on), total: fmtNumber(total) });
  // One template for the heading row and every Room row, so the columns line up (below md: one column, see the cells; the grid needs about 600px, code check L1).
  const row = 'md:grid md:grid-cols-[minmax(12rem,1.5fr)_repeat(var(--room-cols),minmax(5.5rem,1fr))] md:items-center md:gap-x-2';
  return (
    <Card as="section" aria-labelledby="per-room-title" className="p-6">
      <h2 id="per-room-title" className="font-display text-3xl">{t('ModulesPanel.perSpaceTitle')}</h2>
      <p className="mt-1 text-sm text-muted">{t('ModulesPanel.perSpaceIntro')}</p>
      {hasFeatures && (
        <div role="group" aria-label={t('ModulesPanel.perRoomGroups')} className="mt-4 inline-flex rounded-lg border border-line bg-surface p-1">
          {(['core', 'features'] as const).map((g) => (
            <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)} className={clsx('rounded-md px-3.5 py-1.5 text-sm font-semibold transition-colors', group === g ? 'bg-surface-2 text-text' : 'text-muted hover:text-text')}>
              {g === 'core' ? t('ModulesPanel.perRoomCore') : t('ModulesPanel.perRoomFeatures')}
            </button>
          ))}
        </div>
      )}
      <div className="mt-5" style={{ '--room-cols': columns.length } as CSSProperties}>
        <div aria-hidden className={clsx('hidden border-b border-line px-3 pb-3', row)}>
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('ModulesPanel.space')}</span>
          {columns.map((c) => {
            const on = spaces.filter((s) => s.modules.find((m) => m.id === c.id)?.on).length;
            return (
              <span key={c.id} className="flex flex-col items-center gap-0.5 text-center">
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{label(c)}</span>
                <span className={clsx('text-[11px] tabular-nums', on < spaces.length ? 'text-tungsten' : 'text-muted')}>{count(on, spaces.length)}</span>
              </span>
            );
          })}
        </div>
        <ul className="flex flex-col gap-3 md:gap-0 md:divide-y md:divide-line">
          {spaces.map(({ space, modules: all }) => {
            const modules = all.filter((m) => inGroup(m.id));
            const on = modules.filter((m) => m.on).length;
            return (
              <li key={space.id} data-room-row={space.id} className={clsx('rounded-xl border border-line bg-surface-2/40 p-3 transition-colors md:rounded-lg md:border-0 md:bg-transparent md:px-3 md:py-2.5 md:hover:bg-surface-2/60', row)}>
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar member={{ displayName: space.name, avatar: roomPicture(space) }} liveAs={null} onlineDot={false} size="sm" shape="square" className="size-8" />
                  <div className="min-w-0">
                    <p className="break-words font-medium leading-snug">{space.name}</p>
                    <p className={clsx('text-xs tabular-nums', on < modules.length ? 'text-tungsten' : 'text-muted')}>{count(on, modules.length)}</p>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 md:contents">
                  {modules.map((m) => (
                    <div key={m.id} className="flex items-center justify-between gap-3 rounded-lg bg-surface/60 px-3 py-2 md:justify-center md:bg-transparent md:p-0">
                      <span aria-hidden className="min-w-0 break-words text-sm text-muted md:hidden">{label(m)}</span>
                      <Switch checked={m.on} label={t('ModulesPanel.inSpace', { module: label(m), space: space.name })} disabled={pending} onChange={(next) => onChange(space.id, m.id, next)} />
                    </div>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}

/**
 * Admin, Modules with the Grouped menu switch on (Joey, 2026-11-28, option B): Grouped menu itself first, then a card per
 * group with its own switch, folding open and shut (remembered in this browser). A group switched off holds its switches
 * as they are; a switch not yet in a group shows under More.
 */
function GroupedModules({ modules, renderRow, pending, onGroup }: {
  modules: ModuleSetting[]; renderRow: RenderRow; pending: boolean; onGroup: (id: CommunityModuleId, on: boolean) => void;
}) {
  const { t } = useT('admin');
  const words = useModuleWords();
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
                {q ? s.mods.map((m) => renderRow(m, !groupOn)) : nestedRows(s.mods, modules, renderRow, words.label, { held: !groupOn, offNote: words.offNote })}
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
function AccessControl({ id, label }: { id: AccessModuleId; label: string }) {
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
  const offersAdminsOnly = isTieredModule(id) && ADMINS_ONLY_MODULES.includes(id);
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
      {isTieredModule(id) && ACTION_TIERS[id]?.map((a) => (
        <p key={a.action} className="text-xs text-muted">{t('AccessControl.action', { action: t(`ModulesPanel.actions.${id}.${a.tier}`, { defaultValue: a.action }), tier: tierLabel(a.tier) })}</p>
      ))}
      {save.errors.length > 0 && <p role="alert" className="mt-1 text-xs text-danger">{save.errors[0]}</p>}
    </fieldset>
  );
}
