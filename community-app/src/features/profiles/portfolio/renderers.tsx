/**
 * Renderer registry: one component per section layout. A new layout means one new entry here;
 * sections themselves are pure data in core/taxonomy/config.ts.
 */
import { isModuleOn } from '@/core/api';
import { tmdbNotice, tmdbPosterUrl } from '@/core/profile/links';
import { fieldText, optionText, reelKindText, sectionText, type PortfolioSectionDef, type SectionLayout } from '@/core/taxonomy';
import { useT } from '@/core/i18n';
import { embedFromUrl } from '@/core/richtext';
import { MediaEmbed, ReelPopupTile, reelPlayable, RichText, useReelPopupOn } from '@/features/richtext';
import type { PortfolioEntry } from '@/core/types';
import { Icon, Still } from '@/design-system';
import { ReelTitle } from './ReelTitle';

type RendererProps = { section: PortfolioSectionDef; entries: PortfolioEntry[] };

const fallbackStill = (alt: string) => ({ from: '#3a3226', to: '#0b0b0d', alt });

function MediaGrid({ section, entries }: RendererProps) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {entries.map((e) => (
        <li key={e.id}>
          <figure>
            <Still still={e.still ?? fallbackStill(e.values.caption || sectionText(section))} className="aspect-[4/5] w-full" />
            {e.values.caption && <figcaption className="mt-2 text-xs text-muted">{e.values.caption}</figcaption>}
          </figure>
        </li>
      ))}
    </ul>
  );
}

/** Under each reel: its title and length, then its type when the member picked one (the section's name is the heading above). */
function ReelWords({ values }: { values: PortfolioEntry['values'] }) {
  const kind = isModuleOn('video_types') && reelKindText(values);
  return (
    <>
      <p className="mt-2 break-words text-sm"><ReelTitle title={values.title} length={values.length} /></p>
      {kind && <p className="break-words text-xs text-muted">{kind}</p>}
    </>
  );
}

/**
 * Reels side by side (Joey, 2026-11-12): a player for each YouTube or Vimeo link, or an uploaded file. With the
 * reel_popup switch on (Joey, 2026-11-26), each playable reel is a picture that opens and plays in a pop-up card, which
 * swipes to the member's other reels (MemberReels, around the sections).
 */
function Reel({ entries }: RendererProps) {
  const { t } = useT('profiles');
  const popup = useReelPopupOn();
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {entries.map((e) => {
        const video = e.values.video?.trim();
        const playable = popup ? reelPlayable(video) : null;
        if (playable) {
          return (
            <li key={e.id} className="min-w-0">
              <ReelPopupTile id={e.id} info={playable} title={e.values.title || t('Reel.reel')} still={e.still} />
              <ReelWords values={e.values} />
            </li>
          );
        }
        if (video && embedFromUrl(video)?.player === 'iframe') {
          return (
            <li key={e.id} className="min-w-0">
              <MediaEmbed url={video} className="my-0" />
              <ReelWords values={e.values} />
            </li>
          );
        }
        if (video && (video.startsWith('blob:') || embedFromUrl(video)?.player === 'video')) {
          return (
            <li key={e.id} className="min-w-0">
              <video src={video} controls preload="metadata" className="block aspect-video w-full border border-line bg-black" aria-label={e.values.title || t('Reel.reel')} />
              <ReelWords values={e.values} />
            </li>
          );
        }
        return (
        <li key={e.id}>
          <div className="relative">
            <Still still={e.still ?? fallbackStill(e.values.title ?? t('Reel.reel'))} className="aspect-video w-full" />
            <span className="absolute inset-0 grid place-items-center">
              <span className="grid size-14 place-items-center rounded-full bg-black/50 text-white ring-1 ring-white/30"><Icon name="play" className="ml-1 size-5" /></span>
            </span>
          </div>
          <ReelWords values={e.values} />
          <p className="text-[11px] text-muted">{t('Reel.sample')}</p>
        </li>
        );
      })}
    </ul>
  );
}

function Credits({ section, entries }: RendererProps) {
  const { t } = useT('profiles');
  const roleField = section.fields.find((f) => f.key === 'role');
  const hasPosters = entries.some((e) => Boolean(tmdbPosterUrl(e.values.poster)));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-start text-sm">
        <thead>
          <tr className="border-b border-line text-[10px] uppercase tracking-[0.14em] text-muted">
            <th scope="col" className="py-2 pe-4 font-semibold">{t('Credits.title')}</th>
            <th scope="col" className="py-2 pe-4 font-semibold">{roleField ? fieldText(section.id, roleField) : t('Credits.role')}</th>
            <th scope="col" className="py-2 pe-4 font-semibold">{t('Credits.year')}</th>
            <th scope="col" className="py-2 font-semibold">{t('Credits.notes')}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => {
            const poster = tmdbPosterUrl(e.values.poster);
            return (
              <tr key={e.id} className="border-b border-line/60 align-top">
                <td className="py-3 pe-4 font-display text-lg leading-tight">
                  {poster ? (
                    <div className="flex items-start gap-3">
                      <img src={poster} alt="" loading="lazy" decoding="async" className="h-16 w-11 shrink-0 rounded-sm border border-line/60 object-cover" />
                      <span className="min-w-0">{e.values.title}</span>
                    </div>
                  ) : e.values.title}
                </td>
                <td className="py-3 pe-4">{e.values.role}</td>
                <td className="py-3 pe-4 tabular-nums text-muted">{e.values.year}</td>
                <td className="py-3 text-muted">{e.values.note}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {hasPosters && <p className="mt-2 text-xs text-muted">{tmdbNotice()}</p>}
    </div>
  );
}

function Samples({ entries }: RendererProps) {
  return (
    <ul className="flex flex-col divide-y divide-line">
      {entries.map((e) => (
        <li key={e.id} className="py-3 first:pt-0">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <p className="font-display text-xl">{e.values.title}</p>
            {e.values.format && <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-tungsten">{optionText(e.values.format)}</span>}
            {e.values.meta && <span className="text-xs text-muted">{e.values.meta}</span>}
          </div>
          {e.values.detail && <RichText text={e.values.detail} size="sm" className="mt-1 text-text/85" />}
        </li>
      ))}
    </ul>
  );
}

function Chips({ entries }: RendererProps) {
  return (
    <ul className="flex flex-wrap gap-2">
      {entries.map((e) => <li key={e.id} className="border border-line px-3 py-1.5 text-sm">{e.values.item}</li>)}
    </ul>
  );
}

export const sectionRenderers: Record<SectionLayout, (props: RendererProps) => React.ReactNode> = {
  'media-grid': MediaGrid,
  reel: Reel,
  credits: Credits,
  samples: Samples,
  chips: Chips,
};
