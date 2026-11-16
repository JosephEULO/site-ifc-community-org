import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getAdminSettings, getModuleAccessRule, setCommunityModule, setModuleAccess, setSpaceModule } from '@/core/api';
import { ACTION_TIERS, ADMINS_ONLY_MODULES, adminsOnly, describeRule, isAdminsOnly, isTieredModule, type AccessRule, type TieredModuleId } from '@/core/membership/moduleAccess';
import { TIERS } from '@/core/membership/tiers';
import type { CommunityModuleId, SpaceModuleId } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Button, Card, Skeleton, Switch } from '@/design-system';
import { removeDemoContent } from '@/core/demo';
import { isSuperAdmin } from '@/core/permissions';
import { useAdminMutation } from './useAdminMutation';

/** Module switches: community-wide and per Space. Off hides a module; its data is kept. */
export function ModulesPanel() {
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const { data } = useQuery({ queryKey: ['admin-settings', account.id, version], queryFn: () => getAdminSettings(viewer), placeholderData: keepPreviousData });
  const community = useAdminMutation(({ id, on }: { id: CommunityModuleId; on: boolean }) => setCommunityModule(viewer, id, on));
  const perSpace = useAdminMutation(({ spaceId, id, on }: { spaceId: string; id: SpaceModuleId; on: boolean }) => setSpaceModule(viewer, spaceId, id, on));

  if (!data) return <Skeleton className="h-64" />;
  const errors = [...community.errors, ...perSpace.errors];

  return (
    <div className="flex flex-col gap-8">
      <Card as="section" className="p-6">
        <h2 className="font-display text-3xl">Community modules</h2>
        <p className="mt-1 text-sm text-muted">Switching a module off hides it for everyone and keeps all of its content. Home, Spaces, the Lab preview and Admin are always on. "Who can use it" sets which tiers get each module; you always have full use.</p>
        <ul className="mt-4 divide-y divide-line">
          {data.modules.map((m) => (
            <li key={m.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 py-4">
              <div>
                <p className="font-medium">{m.label}</p>
                <p id={`mod-${m.id}`} className="mt-0.5 text-sm text-muted">{m.description}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                <Switch checked={m.on} label={m.label} describedBy={`mod-${m.id}`} disabled={community.pending} onChange={(on) => community.run({ id: m.id, on })} />
              </div>
              {m.id === 'demo_content' && <RemoveDemo />}
              {isTieredModule(m.id) ? <AccessControl id={m.id} label={m.label} /> : m.id === 'lab_applications' ? <p className="basis-full text-xs text-muted">Who can use it: approval only. Lab access always comes from your approval, whatever someone's tier.</p> : null}
            </li>
          ))}
        </ul>
      </Card>

      <Card as="section" className="p-6">
        <h2 className="font-display text-3xl">Per Space</h2>
        <p className="mt-1 text-sm text-muted">Turn parts of a single Space off without touching the rest of the community.</p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-[11px] uppercase tracking-[0.14em] text-muted">
                <th scope="col" className="py-3 pr-4 font-semibold">Space</th>
                {data.spaces[0]?.modules.map((m) => <th key={m.id} scope="col" className="px-3 py-3 font-semibold">{m.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.spaces.map(({ space, modules }) => (
                <tr key={space.id} className="border-b border-line last:border-0">
                  <th scope="row" className="py-3 pr-4 font-medium">{space.name}</th>
                  {modules.map((m) => (
                    <td key={m.id} className="px-3 py-3">
                      <Switch checked={m.on} label={`${m.label} in ${space.name}`} disabled={perSpace.pending} onChange={(on) => perSpace.run({ spaceId: space.id, id: m.id, on })} />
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
 * Demo Content's clean-up (Joey, 2026-11-16): deletes every demo person, project, Space, event and casting call, then
 * switches the module off. Real members' posts, resources and casting calls inside demo items are kept and moved out
 * first; their chats with demo people, RSVPs to demo events, applications to demo casting calls and saves of demo
 * items go with them (code check H2). Super Admin only.
 */
function RemoveDemo() {
  const { viewer } = useViewer();
  const [done, setDone] = useState('');
  const remove = useAdminMutation(() => removeDemoContent(viewer), (r) => setDone(
    `Removed ${r.people} people, ${r.projects} projects, ${r.spaces} Spaces, ${r.events} events and ${r.castingCalls} casting calls.`
    + (r.keptPosts || r.keptResources || r.keptCastingCalls ? ` Kept members' ${r.keptPosts ?? 0} posts, ${r.keptResources ?? 0} resources and ${r.keptCastingCalls ?? 0} casting calls.` : '')
    + (r.removedChats || r.removedRsvps || r.removedApplications ? ` Removed with the demo: ${r.removedChats ?? 0} chats with demo people, ${r.removedRsvps ?? 0} RSVPs and ${r.removedApplications ?? 0} applications.` : '')));
  if (!isSuperAdmin(viewer)) return null;
  return (
    <div className="basis-full border border-line bg-surface-2 p-3 text-sm">
      <p className="text-muted">Done with the demo? Removing it deletes every demo person, project, Space, event and casting call. Members’ own posts and resources in demo Spaces, and their casting calls on demo projects, are kept and moved out first. Their chats with demo people (their own messages in those chats included), RSVPs to demo events, applications to demo casting calls, saved demo items, and live rooms and meetings held in demo Spaces are deleted with the demo.</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button type="button" variant="danger" disabled={remove.pending}
          onClick={() => { if (window.confirm('Remove all demo content for good? Members’ chats with demo people (their own messages too), and their RSVPs and applications to demo items, are deleted with it. This can’t be undone.')) remove.run(undefined); }}>Remove demo content</Button>
        {done && <p role="status" className="text-xs text-muted">{done}</p>}
        {remove.errors[0] && <p role="alert" className="text-xs text-danger">{remove.errors[0]}</p>}
      </div>
    </div>
  );
}

/** "Who can use it": a minimum tier or a pick of tiers, and what everyone else sees. */
function AccessControl({ id, label }: { id: TieredModuleId; label: string }) {
  const { viewer } = useViewer();
  useSession((s) => s.storeVersion); // re-read after saves
  const saved = getModuleAccessRule(id);
  const [rule, setRule] = useState<AccessRule>(saved);
  const save = useAdminMutation((next: AccessRule) => setModuleAccess(viewer, id, next));
  const changed = JSON.stringify(rule) !== JSON.stringify(saved);
  const offersAdminsOnly = ADMINS_ONLY_MODULES.includes(id);
  const selectValue = rule.kind === 'min' ? rule.tier : offersAdminsOnly && isAdminsOnly(rule) ? 'admins' : 'pick';
  const pickId = `access-${id}`;
  return (
    <fieldset className="basis-full border border-line bg-surface-2 p-3">
      <legend className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Who can use {label}</legend>
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1 text-xs text-muted" htmlFor={pickId}>Tiers
          <select id={pickId} value={selectValue} onChange={(e) => setRule(e.target.value === 'admins' ? adminsOnly(rule.below) : e.target.value === 'pick'
            ? { kind: 'pick', tiers: rule.kind === 'pick' && rule.tiers.length ? rule.tiers : TIERS.slice(TIERS.findIndex((t) => t.id === (rule.kind === 'min' ? rule.tier : 'community'))).map((t) => t.id), below: rule.below }
            : { kind: 'min', tier: e.target.value as AccessRule extends { tier: infer T } ? T : never, below: rule.below })}
            className="border border-line bg-surface px-2.5 py-2 text-sm text-text focus:border-tungsten focus:outline-none">
            {TIERS.map((t) => <option key={t.id} value={t.id}>{t.id === 'community' ? 'Everyone (free and up)' : `${t.name} and up`}</option>)}
            <option value="pick">Pick tiers…</option>
            {offersAdminsOnly && <option value="admins">Admins only</option>}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">Everyone else
          <select value={rule.below} onChange={(e) => setRule({ ...rule, below: e.target.value as 'locked' | 'view' })}
            className="border border-line bg-surface px-2.5 py-2 text-sm text-text focus:border-tungsten focus:outline-none">
            <option value="locked">{selectValue === 'admins' ? 'Sees it locked' : 'Sees it locked, with an upgrade prompt'}</option>
            <option value="view">Can look, but not take part</option>
          </select>
        </label>
        <button type="button" disabled={!changed || save.pending} onClick={() => save.run(rule)} className="label-caps px-3 py-2 text-tungsten enabled:hover:underline disabled:text-muted">{save.pending ? 'Saving…' : 'Save'}<span className="sr-only"> who can use {label}</span></button>
      </div>
      {rule.kind === 'pick' && selectValue !== 'admins' && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2" role="group" aria-label={`Tiers that can use ${label}`}>
          {TIERS.map((t) => (
            <label key={t.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--color-tungsten)]" checked={rule.tiers.includes(t.id)}
                onChange={(e) => setRule({ ...rule, tiers: e.target.checked ? [...rule.tiers, t.id] : rule.tiers.filter((x) => x !== t.id) })} />
              {t.name}
            </label>
          ))}
        </div>
      )}
      <p className="mt-2 text-xs text-muted">Now: {describeRule(saved)}{saved.below === 'view' ? '; others can look' : '; others see it locked'}.</p>
      {ACTION_TIERS[id]?.map((a) => (
        <p key={a.action} className="text-xs text-muted">{a.action}: {TIERS.find((t) => t.id === a.tier)?.name} and up.</p>
      ))}
      {save.errors.length > 0 && <p role="alert" className="mt-1 text-xs text-danger">{save.errors[0]}</p>}
    </fieldset>
  );
}
