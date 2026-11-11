import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getAdminSettings, setCommunityModule, setSpaceModule } from '@/core/api/mockApi';
import type { CommunityModuleId, SpaceModuleId } from '@/core/api/adminStore';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { Card, Skeleton, Switch } from '@/design-system';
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
        <p className="mt-1 text-sm text-muted">Switching a module off hides it for everyone and keeps all of its content. Home, Spaces, the Lab preview and Admin are always on.</p>
        <ul className="mt-4 divide-y divide-line">
          {data.modules.map((m) => (
            <li key={m.id} className="flex items-start justify-between gap-6 py-4">
              <div>
                <p className="font-medium">{m.label}</p>
                <p id={`mod-${m.id}`} className="mt-0.5 text-sm text-muted">{m.description}</p>
              </div>
              <Switch checked={m.on} label={m.label} describedBy={`mod-${m.id}`} disabled={community.pending} onChange={(on) => community.run({ id: m.id, on })} />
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
