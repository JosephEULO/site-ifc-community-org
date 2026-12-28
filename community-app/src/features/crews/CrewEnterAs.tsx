/**
 * "Enter as" on a challenge's entry form (Joey, Dec 2, 2026: "Crews can also enter challenges"): a member who is the
 * Producer or a Co-lead of an approved crew enters as themselves or for that crew. Shows nothing for anyone else.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useViewer } from '@/core/auth/useViewer';
import { leadsCrew, listCrews } from '@/core/crews';
import { useT } from '@/core/i18n';
import { canSeeCrews, useCrewsKey } from './CrewParts';

export function CrewEnterAs({ value, onChange }: { value: string; onChange: (crewId: string) => void }) {
  const { t } = useT('crews');
  const { viewer } = useViewer();
  const key = useCrewsKey();
  const shown = canSeeCrews(viewer);
  const { data = [] } = useQuery({ queryKey: ['crews', 'list', 'mine', ...key], queryFn: () => listCrews(viewer, 'mine'), enabled: shown });
  const mine = data.filter((c) => c.status === 'approved' && leadsCrew(c.myRole));
  if (!shown || !mine.length) return null;
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('enterAs.title')}</legend>
      <label className="inline-flex items-center gap-2 text-sm"><input type="radio" name="enter-as" checked={!value} onChange={() => onChange('')} />{t('enterAs.myself')}</label>
      {mine.map((c) => (
        <label key={c.id} className="inline-flex items-center gap-2 text-sm"><input type="radio" name="enter-as" checked={value === c.id} onChange={() => onChange(c.id)} />{t('enterAs.crew', { name: c.name })}</label>
      ))}
      <p className="text-xs text-muted">{t('enterAs.hint')}</p>
    </fieldset>
  );
}

/** "For the crew …" on an entry made for a crew. */
export function CrewOnEntry({ crew }: { crew: { slug: string; name: string } | null }) {
  const { t } = useT('crews');
  if (!crew) return null;
  return <p className="text-xs text-muted">{t('enterAs.onEntry')} <Link to={`/crews/${crew.slug}`} className="text-tungsten hover:underline">{crew.name}</Link></p>;
}
