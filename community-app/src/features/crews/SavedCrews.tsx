/**
 * Saved crews, on Saved (switch saved_everything): the crews the member saved, from ?saved=1. Follows the Independent
 * Crews switch like every other group follows its own page's switch.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { listCrews } from '@/core/crews';
import { useT } from '@/core/i18n';
import { canSeeCrews, crewPlace, useCrewsKey } from './CrewParts';

export function SavedCrews({ rowClass }: { rowClass: string }) {
  const { t } = useT('crews');
  const { t: tc } = useT('community');
  const { viewer } = useViewer();
  const key = useCrewsKey();
  const shown = canSeeCrews(viewer);
  const { data = [] } = useQuery({ queryKey: ['crews', 'list', 'saved', ...key], queryFn: () => listCrews(viewer, 'saved'), enabled: shown });
  if (!shown || !data.length) return null;
  return (
    <section aria-labelledby="saved-crews" className="mb-8">
      <h2 id="saved-crews" className="label-caps mb-3 text-muted">{tc('SavedPage.savedCrews')} <span className="tabular-nums">({data.length})</span></h2>
      <ul className="flex flex-col gap-2">
        {data.map((c) => (
          <li key={c.id}><Link to={`/crews/${c.slug}`} className={rowClass}>
            <span className="block font-medium">{c.name}</span>
            <span className="text-xs text-text/85">{crewPlace(t, c)}</span>
          </Link></li>
        ))}
      </ul>
    </section>
  );
}
