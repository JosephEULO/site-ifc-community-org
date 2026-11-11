import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getMemberById, getProjects } from '@/core/api/mockApi';
import { Card, PageHeader, Pill, Reveal, Skeleton, Still } from '@/design-system';

export function ProjectsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  return (
    <div>
      <PageHeader eyebrow="Make" title="Projects and challenges">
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
                  <Still still={p.still} className="h-44" />
                  <div className="p-5">
                    <div className="flex flex-wrap gap-2">
                      <Pill tone={isChallenge ? 'lab' : 'tungsten'}>{p.kind}</Pill>
                      <Pill>{p.stage}</Pill>
                    </div>
                    <h2 className="mt-3 font-display text-2xl">{p.title}</h2>
                    <p className="mt-1 text-sm text-muted">{p.summary}</p>
                    <p className="mt-4 text-xs uppercase tracking-wider text-muted">Looking for</p>
                    <p className="mt-1 text-sm">{p.lookingFor.join(' · ')}</p>
                    {owner && (
                      <p className="mt-4 text-xs text-muted">
                        Led by <Link to={`/members/${owner.handle}`} className="text-text hover:underline">{owner.displayName}</Link>
                        {isChallenge && ' · Lab members'}
                      </p>
                    )}
                  </div>
                </Card>
              </Reveal>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
