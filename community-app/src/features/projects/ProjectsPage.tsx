import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { getMemberById, getProjects, setProjectPicture } from '@/core/api/mockApi';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canManageCommunityContent } from '@/core/permissions';
import type { ProjectPreview } from '@/core/types';
import { Button, Card, PageHeader, Pill, Reveal, Skeleton, Still } from '@/design-system';
import { PictureEditButton } from '../media/PictureEditor';
import { useRefreshAfterPicture } from '../media/usePictureSaver';
import { ProjectFormDialog } from './ProjectFormDialog';

export function ProjectsPage() {
  const version = useSession((s) => s.storeVersion);
  const { data, isLoading } = useQuery({ queryKey: ['projects', version], queryFn: getProjects });
  const { viewer } = useViewer();
  const canManage = canManageCommunityContent(viewer);
  const refresh = useRefreshAfterPicture();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ProjectPreview | null>(null);
  return (
    <div>
      <PageHeader eyebrow="Make" title="Projects & Challenges" actions={canManage ? <Button type="button" onClick={() => setCreating(true)}>Create a project or challenge</Button> : undefined}>
        Films in motion across the community, and the challenges that get new ones started.
      </PageHeader>
      <ul className="grid gap-5 md:grid-cols-2">
        {isLoading && [0, 1].map((i) => <li key={i}><Skeleton className="h-64" /></li>)}
        {data?.map((p, i) => {
          const owner = getMemberById(p.ownerId);
          const isChallenge = p.kind === 'Challenge';
          return (
            <li key={p.id}>
              <Reveal index={i} className="h-full">
                <Card className="h-full overflow-hidden">
                  <Still still={p.still} className="h-44">
                    {canManage && (
                      <div className="absolute right-3 top-3 z-10">
                        <PictureEditButton slot="banner" trigger="overlay" ownerLabel={`${p.title}’s`} current={p.still} onSave={async (pic) => refresh(await setProjectPicture(viewer, p.id, pic))} />
                      </div>
                    )}
                  </Still>
                  <div className="p-5">
                    <div className="flex flex-wrap gap-2">
                      <Pill tone={isChallenge ? 'lab' : 'tungsten'}>{p.kind}</Pill>
                      <Pill>{p.stage}</Pill>
                      {p.status === 'closed' && <Pill>Closed</Pill>}
                    </div>
                    <h2 className="mt-3 font-display text-2xl">{p.title}</h2>
                    <p className="mt-1 text-sm text-muted">{p.summary}</p>
                    {p.lookingFor.length > 0 && p.status !== 'closed' && (
                      <>
                        <p className="mt-4 text-xs uppercase tracking-wider text-muted">Looking for</p>
                        <p className="mt-1 text-sm">{p.lookingFor.join(' · ')}</p>
                      </>
                    )}
                    {p.deadline && <p className="mt-3 text-xs text-muted">Deadline {new Date(`${p.deadline}T12:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}</p>}
                    {owner && (
                      <p className="mt-4 text-xs text-muted">
                        Led by <Link to={`/members/${owner.handle}`} className="text-text hover:underline">{owner.displayName}</Link>
                        {isChallenge && ' · Lab members'}
                      </p>
                    )}
                    {canManage && <Button type="button" variant="ghost" className="mt-3 px-3 py-1.5" onClick={() => setEditing(p)}>Edit<span className="sr-only"> {p.title}</span></Button>}
                  </div>
                </Card>
              </Reveal>
            </li>
          );
        })}
      </ul>
      {creating && <ProjectFormDialog onClose={() => setCreating(false)} />}
      {editing && <ProjectFormDialog project={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
