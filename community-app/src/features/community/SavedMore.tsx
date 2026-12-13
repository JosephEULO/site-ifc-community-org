import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getProjects, isModuleOn } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { useSession } from '@/core/auth/session';
import { isClosed, listCastingCalls, listJobs, listSavedListings, listingKey } from '@/core/collab';
import { getProjectDirectory } from '@/core/projectsDir';
import { useT } from '@/core/i18n';
import { SavedCrews } from '../crews/SavedCrews';

const rowClass = 'block rounded-lg border border-line bg-surface px-4 py-3 text-sm transition hover:border-tungsten/60';

function Group({ id, title, count, children }: { id: string; title: string; count: number; children: React.ReactNode }) {
  if (!count) return null;
  return (
    <section aria-labelledby={id} className="mb-8">
      <h2 id={id} className="label-caps mb-3 text-muted">{title} <span className="tabular-nums">({count})</span></h2>
      <ul className="flex flex-col gap-2">{children}</ul>
    </section>
  );
}

/**
 * Everything else with a save button, on Saved, one group per kind (Joey, 2026-11-28: "Any object that can be saved should
 * appear in the Saved Section in the Menu"; switch saved_everything, off at first): projects, casting calls, crews and jobs.
 * Members and posts were there already. Each group follows its own page's switch. Only the member sees their saves.
 */
export function SavedMore() {
  const { t } = useT('community');
  const { viewer, account } = useViewer();
  const version = useSession((s) => s.storeVersion);
  const on = isModuleOn('saved_everything') && Boolean(viewer.member);
  const projectsOn = on && isModuleOn('projects');
  const castingOn = on && isModuleOn('casting');
  const jobsOn = on && isModuleOn('jobs');
  // The same lists (and cache keys) the Projects, Casting and Jobs pages read, so a save there shows here at once.
  const { data: dir = [] } = useQuery({ queryKey: ['project-directory', account.id, version], queryFn: () => getProjectDirectory(viewer), enabled: projectsOn });
  const { data: projects = [] } = useQuery({ queryKey: ['projects', version], queryFn: () => getProjects(), enabled: projectsOn });
  const { data: savedKeys = [] } = useQuery({ queryKey: ['saved-listings', account.id, version], queryFn: () => listSavedListings(viewer), enabled: castingOn || jobsOn });
  // Closed ones too, so a saved call or job that has closed stays here, marked Closed (Joey, Nov 28: "Keep it, mark Closed"; a filled job, or one
  // whose apply-by date has passed, counts as closed).
  const { data: calls = [] } = useQuery({ queryKey: ['casting', account.id, version, 'saved'], queryFn: () => listCastingCalls(viewer, { includeClosed: true }), enabled: castingOn && savedKeys.length > 0 });
  const { data: jobs = [] } = useQuery({ queryKey: ['jobs', account.id, version, 'saved'], queryFn: () => listJobs(viewer, { includeClosed: true }), enabled: jobsOn && savedKeys.length > 0 });
  if (!on) return null;

  const savedProjectIds = new Set(dir.filter((d) => d.saved).map((d) => d.id));
  const savedProjects = projectsOn ? projects.filter((p) => savedProjectIds.has(p.id)) : [];
  const keys = new Set(savedKeys);
  const savedCalls = castingOn ? calls.filter((c) => keys.has(listingKey({ castingCallId: c.id }))) : [];
  const savedJobs = jobsOn ? jobs.filter((j) => keys.has(listingKey({ jobId: j.id }))) : [];

  return (
    <>
      <Group id="saved-projects" title={t('SavedPage.savedProjects')} count={savedProjects.length}>
        {savedProjects.map((p) => (
          <li key={p.id}><Link to={`/projects/${p.id}`} className={rowClass}>
            <span className="block font-medium">{p.title}</span>
            {p.summary && <span className="line-clamp-2 text-text/85">{p.summary}</span>}
          </Link></li>
        ))}
      </Group>
      <Group id="saved-casting" title={t('SavedPage.savedCasting')} count={savedCalls.length}>
        {savedCalls.map((c) => (
          <li key={c.id}><Link to={`/casting/${c.id}`} className={rowClass}>
            <span className="block font-medium">{c.roleName}{c.title ? <span className="font-normal text-text/85"> · {c.title}</span> : null}</span>
            <span className="text-xs text-text/85">{[c.remote ? t('SavedPage.remote') : c.location, isClosed(c) ? t('SavedPage.closed') : ''].filter(Boolean).join(' · ')}</span>
          </Link></li>
        ))}
      </Group>
      <SavedCrews rowClass={rowClass} />
      <Group id="saved-jobs" title={t('SavedPage.savedJobs')} count={savedJobs.length}>
        {savedJobs.map((j) => (
          <li key={j.id}><Link to={`/jobs/${j.id}`} className={rowClass}>
            <span className="block font-medium">{j.title}</span>
            <span className="text-xs text-text/85">{[j.rate, j.remote ? t('SavedPage.remote') : j.location, isClosed(j) ? t('SavedPage.closed') : ''].filter(Boolean).join(' · ')}</span>
          </Link></li>
        ))}
      </Group>
    </>
  );
}
