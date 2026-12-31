/**
 * Near Me's further sections (owner, Dec 23, 2026: "Add 1 to 5" and "include a section for ONLINE Indie Film Collective
 * things"): the member's own chapter, crews based near them, screenings, and what the Collective does online.
 */
import { Link } from 'react-router';
import type { Chapter } from '@/core/chapters';
import type { CrewCard } from '@/core/crews';
import { useT } from '@/core/i18n';
import { Icon } from '@/design-system';
import { ChapterTile } from '../../chapters/ChapterCards';
import { CrewCardView } from '../../crews/CrewParts';
import { DateChip, SectionTitle, StudioCard, whenLabel } from '../kit';
import { MiniIcon } from './bits';

type IconName = Parameters<typeof Icon>[0]['name'];

export function NearChapters({ chapters }: { chapters: Chapter[] }) {
  const { t } = useT('studioDiscover');
  return (
    <StudioCard aria-labelledby="near-chapter" className="flex flex-col gap-4 p-5">
      <SectionTitle id="near-chapter" to="/chapters">{t('Near.chapter')}</SectionTitle>
      <ul className="grid gap-3 sm:grid-cols-2">{chapters.map((c, at) => <ChapterTile key={c.id} chapter={c} mine at={at} />)}</ul>
    </StudioCard>
  );
}

export function NearCrews({ crews }: { crews: CrewCard[] }) {
  const { t } = useT('studioDiscover');
  return (
    <StudioCard aria-labelledby="near-crews" className="flex flex-col gap-4 p-5">
      <SectionTitle id="near-crews" to="/crews">{t('Near.crews')}</SectionTitle>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{crews.map((c) => <li key={c.id}><CrewCardView crew={c} headingLevel="h3" /></li>)}</ul>
    </StudioCard>
  );
}

/** One line of a list: a dated thing (its date box) or an undated one (its icon), its title and a short line. */
export interface NearRow { id: string; to: string; title: string; line: string; iso?: string; icon?: IconName }

export function NearList({ id, title, to, rows, children }: { id: string; title: string; to?: string; rows: NearRow[]; children?: React.ReactNode }) {
  return (
    <StudioCard aria-labelledby={id} className="flex flex-col gap-4 p-5">
      <SectionTitle id={id} to={to}>{title}</SectionTitle>
      {children}
      {rows.length > 0 && (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => (
            <li key={r.id} className="relative flex items-center gap-3 border-t border-line pt-3 first:border-t-0 first:pt-0">
              {r.iso ? <DateChip iso={r.iso} eventId={r.id} /> : <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-lg bg-tungsten/15"><Icon name={r.icon ?? 'globe'} className="size-5 text-tungsten" /></span>}
              <div className="min-w-0 flex-1">
                <h3 className="break-words text-sm font-medium"><Link to={r.to} className="after:absolute after:inset-0 hover:text-tungsten as-written">{r.title}</Link></h3>
                <p className="break-words text-xs text-text/85">{[r.line, r.iso ? whenLabel(r.iso) : ''].filter(Boolean).join(' • ')}</p>
              </div>
              <MiniIcon name="chevronRight" className="size-4 shrink-0 text-tungsten" />
            </li>
          ))}
        </ul>
      )}
    </StudioCard>
  );
}

/** Online with the Collective: places that are always open, then what's coming up online and remote work. Open to everyone,
 *  wherever they live, so it shows even when nothing is near. */
export function OnlineSection({ rows, places }: { rows: NearRow[]; places: { to: string; label: string; icon: IconName }[] }) {
  const { t } = useT('studioDiscover');
  return (
    <NearList id="near-online" title={t('Near.online')} rows={rows}>
      <p className="-mt-2 text-sm text-text/85">{t('Near.onlineBody')}</p>
      {places.length > 0 && (
        <ul aria-label={t('Near.onlinePlaces')} className="flex flex-wrap gap-2">
          {places.map((p) => (
            <li key={p.to}><Link to={p.to} className="inline-flex items-center gap-2 rounded-lg border border-line px-3.5 py-2 text-sm font-medium transition hover:border-tungsten hover:text-tungsten"><Icon name={p.icon} className="size-4 text-tungsten" />{p.label}</Link></li>
          ))}
        </ul>
      )}
    </NearList>
  );
}
