import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { getProjects, setPageAbout, setProjectPicture } from '@/core/api';
import { useSession } from '@/core/auth/session';
import { useViewer } from '@/core/auth/useViewer';
import { canManageCommunityContent, isSuperAdmin } from '@/core/permissions';
import { HeroBanner } from '../hero/HeroBanner';
import type { ProjectPreview } from '@/core/types';
import { AiBadge, showsAiTag, Button, Card, PageHeader, Pill, Reveal, Skeleton } from '@/design-system';
import { AdminSection, PageAdminPanel } from '../admin/PageAdminPanel';
import { EditableAbout } from '../admin/EditableAbout';
import { useRefreshAfterPicture } from '../media/usePictureSaver';
import { MoveToTrash } from '@/features/admin/MoveToTrash';
import { ProjectFormDialog } from './ProjectFormDialog';
import { useMembersById } from '@/core/members/useMembersById';
import { fmtDate, Trans, useT } from '@/core/i18n';
import { useProjectLabels } from './labels';
import { projectBlurb } from './ProjectDetails';

/** One project or challenge, with an About editor and an Admin section for moderators and Super Admins. */
function ProjectCard({ project: p, onEdit }: { project: ProjectPreview; onEdit: () => void }) {
  const { viewer } = useViewer();
  const { t } = useT('projects');
  const labels = useProjectLabels();
  const refresh = useRefreshAfterPicture();
  const [editingAbout, setEditingAbout] = useState(false);
  const canManage = canManageCommunityContent(viewer);
  const owner = useMembersById([p.ownerId]).get(p.ownerId);
  const isChallenge = p.kind === 'Challenge';
  return (
    <Card className="h-full overflow-hidden">
      <HeroBanner banner={p.still} hero={p.hero} label={p.title} compact showAdminNotes={isSuperAdmin(viewer)} className="h-44" />
      <div className="p-5">
        <div className="flex flex-wrap gap-2">
          <Pill tone={isChallenge ? 'lab' : 'tungsten'}>{labels.kind(p.kind)}</Pill>
          <Pill>{labels.stage(p.stage)}</Pill>
          {p.status === 'closed' && <Pill>{t('ProjectCard.closed')}</Pill>}
        </div>
        <h2 className="mt-3 font-display text-2xl"><Link to={`/${isChallenge ? 'challenges' : 'projects'}/${p.id}`} className="hover:text-tungsten as-written">{p.title}</Link></h2>
        <p className="mt-1 text-sm text-muted">{projectBlurb(p)}</p>
        <EditableAbout
          kind="project" name={p.title} text={p.description ?? ''} canEdit={canManage} size="sm"
          editing={editingAbout} onEditingChange={setEditingAbout}
          onSave={async (text) => refresh(await setPageAbout(viewer, { kind: 'project', id: p.id }, text))}
        />
        {p.lookingFor.length > 0 && p.status !== 'closed' && (
          <>
            <p className="mt-4 text-xs uppercase tracking-wider text-muted">{t('ProjectCard.lookingFor')}</p>
            <p className="mt-1 text-sm">{p.lookingFor.join(' · ')}</p>
          </>
        )}
        {p.deadline && <p className="mt-3 text-xs text-muted">{t('ProjectCard.deadline', { date: fmtDate(`${p.deadline}T12:00:00`, { month: 'long', day: 'numeric', year: 'numeric' }) })}</p>}
        {owner && (
          <p className="mt-4 text-xs text-muted">
            <Trans t={t} i18nKey="ProjectCard.ledBy" values={{ name: owner.displayName }} components={{ a: <Link to={`/members/${owner.handle}`} className="text-text hover:underline" /> }} />{showsAiTag(owner) && <AiBadge />}
            {isChallenge && ` · ${t('ProjectCard.labMembers')}`}
          </p>
        )}
        {canManage && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button type="button" variant="ghost" className="px-3 py-1.5" onClick={onEdit}>{t('common:edit')}<span className="sr-only"> {p.title}</span></Button>
            <MoveToTrash kind="project" id={p.id} label={p.title} />
          </div>
        )}
        {canManage && (
          <AdminSection context={p.title} className="mt-3">
            {/* Projects draw no picture over their banner, so there is no picture switch. */}
            <PageAdminPanel
              level={3}
              ownerLabel={t('ProjectCard.ownerLabel', { title: p.title })}
              pictureOwner={{ kind: 'project', id: p.id }}
              banner={{ current: p.still, onSave: async (pic) => refresh(await setProjectPicture(viewer, p.id, pic)) }}
              slides={{ owner: { kind: 'project', id: p.id }, banner: p.still, onChanged: refresh }}
              about={{ onEdit: () => setEditingAbout(true) }}
            />
          </AdminSection>
        )}
      </div>
    </Card>
  );
}

/**
 * Projects, or Challenges on their own page (Joey, 2026-11-13: "Challenges should have its own space separated
 * from Projects"). Each card opens its page with the team, casting calls and, for a challenge, its entries.
 */
export function ProjectsPage({ kind = 'Project' }: { kind?: ProjectPreview['kind'] }) {
  const version = useSession((s) => s.storeVersion);
  // Keep the cards on screen while they refresh, so an open Admin section or slides dialog stays open.
  const { data, isLoading } = useQuery({ queryKey: ['projects', version], queryFn: getProjects, placeholderData: keepPreviousData });
  const { viewer } = useViewer();
  const canManage = canManageCommunityContent(viewer);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ProjectPreview | null>(null);
  const { t } = useT('projects');
  const challenges = kind === 'Challenge';
  return (
    <div>
      <PageHeader eyebrow={t('ProjectsPage.eyebrow')} title={challenges ? t('ProjectsPage.challenges') : t('ProjectsPage.projects')} actions={canManage ? <Button type="button" onClick={() => setCreating(true)}>{challenges ? t('ProjectsPage.createChallenge') : t('ProjectsPage.createProject')}</Button> : undefined}>
        {challenges ? t('ProjectsPage.introChallenges') : t('ProjectsPage.introProjects')}
      </PageHeader>
      <ul className="grid gap-5 md:grid-cols-2">
        {isLoading && [0, 1].map((i) => <li key={i}><Skeleton className="h-64" /></li>)}
        {data && !data.some((p) => p.kind === kind) && <li className="md:col-span-2"><Card className="p-6 text-sm text-muted">{challenges ? t('ProjectsPage.noChallenges') : t('ProjectsPage.noProjects')}</Card></li>}
        {data?.filter((p) => p.kind === kind).map((p, i) => <li key={p.id}><Reveal index={i} className="h-full"><ProjectCard project={p} onEdit={() => setEditing(p)} /></Reveal></li>)}
      </ul>
      {creating && <ProjectFormDialog kind={kind} onClose={() => setCreating(false)} />}
      {editing && <ProjectFormDialog project={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
