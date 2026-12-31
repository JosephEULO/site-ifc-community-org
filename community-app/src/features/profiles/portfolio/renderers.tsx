/**
 * Renderer registry: one component per section layout. A new layout means one new entry here;
 * sections themselves are pure data in core/taxonomy/config.ts.
 */
import { isModuleOn } from '@/core/api';
import { fieldText, optionText, reelKindText, sectionText, type PortfolioSectionDef, type SectionLayout } from '@/core/taxonomy';
import { useT } from '@/core/i18n';
import { embedFromUrl } from '@/core/richtext';
import { MediaEmbed, RichText } from '@/features/richtext';
import type { PortfolioEntry } from '@/core/types';
import { Icon, Still } from '@/design-system';
import { isPhotoValue, PortfolioPhoto, photoUploadsOn } from './PortfolioPhoto';
import { ReelTitle } from './ReelTitle';

type RendererProps = { section: PortfolioSectionDef; entries: PortfolioEntry[] };

const fallbackStill = (alt: string) => ({ from: '#3a3226', to: '#0b0b0d', alt });

/** Headshots and Gallery: the member's own photos while photo uploads are on (headshot_uploads), else the sample frames. */
function MediaGrid({ section, entries }: RendererProps) {
  const { t } = useT('profiles');
  const photos = photoUploadsOn();
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {entries.map((e, i) => {
        const photo = photos && isPhotoValue(e.values.media) ? e.values.media : null;
        const credit = photos ? e.values.photographer?.trim() : '';
        const alt = e.values.caption || t('MediaGrid.alt', { section: sectionText(section), n: i + 1 });
        return (
          <li key={e.id}>
            <figure>
              {photo
                ? <PortfolioPhoto path={photo} alt={alt} className="aspect-[4/5] w-full" />
                : <Still still={e.still ?? fallbackStill(e.values.caption || sectionText(section))} className="aspect-[4/5] w-full" />}
              {(credit || e.values.caption) && (
                <figcaption className="mt-2 text-xs text-muted">
                  {credit && <span className="block">{t('MediaGrid.credit', { name: credit })}</span>}
                  {e.values.caption && <span className="block">{e.values.caption}</span>}
                </figcaption>
              )}
            </figure>
          </li>
        );
      })}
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

/** Reels side by side (Joey, 2026-11-12): a player for each YouTube or Vimeo link, or an uploaded file. */
function Reel({ entries }: RendererProps) {
  const { t } = useT('profiles');
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {entries.map((e) => {
        const video = e.values.video?.trim();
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
          {entries.map((e) => (
            <tr key={e.id} className="border-b border-line/60 align-top">
              <td className="py-3 pe-4 font-display text-lg leading-tight">{e.values.title}</td>
              <td className="py-3 pe-4">{e.values.role}</td>
              <td className="py-3 pe-4 tabular-nums text-muted">{e.values.year}</td>
              <td className="py-3 text-muted">{e.values.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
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
