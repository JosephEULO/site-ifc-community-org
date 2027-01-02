import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { creditImportOn, findCredits } from '@/core/api';
import { useViewer } from '@/core/auth/useViewer';
import { imdbNameId, tmdbNotice, tmdbPosterSrc, tmdbPosterUrl, type FoundCredit, type ProfileLink } from '@/core/profile/links';
import type { PortfolioSectionDef } from '@/core/taxonomy';
import type { PortfolioEntry } from '@/core/types';
import { BACKEND } from '@/core/api/backend';
import { Button, MockBadge } from '@/design-system';
import { AdminDialog, Errors } from '../../admin/AdminDialog';
import { t as translate, useT } from '@/core/i18n';
import { sectionText } from '@/core/taxonomy';

type Portfolio = Record<string, PortfolioEntry[]>;

/** Where a found credit goes by default: acting work to acting credits, the rest to production credits or filmography. */
function defaultSection(credit: FoundCredit, sections: PortfolioSectionDef[]): string {
  const ids = sections.map((s) => s.id);
  const order = credit.kind === 'cast' ? ['acting-credits', 'filmography', 'production-credits'] : ['production-credits', 'filmography', 'acting-credits'];
  return order.find((id) => ids.includes(id)) ?? ids[0]!;
}

const entryOf = (c: FoundCredit, includePosters: boolean): PortfolioEntry => {
  const poster = includePosters ? tmdbPosterUrl(c.poster) : null;
  return {
    id: `tmdb-${c.id}`,
    values: {
      title: c.title,
      role: c.role,
      year: c.year,
      note: c.media === 'tv' ? translate('profiles:ImportCredits.tvSeries') : '',
      ...(poster ? { poster } : {}),
    },
  };
};
const sameCredit = (e: PortfolioEntry, c: FoundCredit) => e.id === `tmdb-${c.id}` || (e.values.title === c.title && e.values.role === c.role && (e.values.year ?? '') === c.year);

/**
 * "Import credits from IMDb" (Joey, 2026-11-14): finds the credits through TMDB from the IMDb link in Links, the member
 * ticks the ones to add and where, and they land in the portfolio form. Nothing is saved until Save profile.
 */
export function ImportCredits({ links, sections, portfolio, onChange }: { links: ProfileLink[]; sections: PortfolioSectionDef[]; portfolio: Portfolio; onChange: (next: Portfolio) => void }) {
  const { t } = useT('profiles');
  const { data: on } = useQuery({ queryKey: ['credit-import-on'], queryFn: creditImportOn });
  const [open, setOpen] = useState(false);
  const creditSections = sections.filter((s) => s.layout === 'credits');
  if (!on || !creditSections.length) return null;
  const imdb = links.find((l) => l.kind === 'imdb' && imdbNameId(l.url))?.url;
  return (
    <div className="flex flex-wrap items-center gap-3 border border-dashed border-line p-4">
      <Button type="button" variant="secondary" disabled={!imdb} onClick={() => setOpen(true)}>{t('ImportCredits.import')}</Button>
      <p className="text-sm text-muted">{imdb ? t('ImportCredits.pickNote') : t('ImportCredits.addImdb')}</p>
      {open && imdb && <ImportDialog imdb={imdb} sections={creditSections} portfolio={portfolio} onChange={onChange} onClose={() => setOpen(false)} />}
    </div>
  );
}

function ImportDialog({ imdb, sections, portfolio, onChange, onClose }: { imdb: string; sections: PortfolioSectionDef[]; portfolio: Portfolio; onChange: (next: Portfolio) => void; onClose: () => void }) {
  const { t } = useT('profiles');
  const { viewer } = useViewer();
  const { data, isLoading } = useQuery({ queryKey: ['found-credits', imdb], queryFn: () => findCredits(viewer, imdb), staleTime: 5 * 60_000 });
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [includePosters, setIncludePosters] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const found = data?.ok ? data.value.credits.filter((c) => !Object.values(portfolio).some((list) => list.some((e) => sameCredit(e, c)))) : [];
  const already = data?.ok ? data.value.credits.length - found.length : 0;
  const hasPosters = found.some((c) => Boolean(tmdbPosterUrl(c.poster)));

  function add() {
    const next: Portfolio = { ...portfolio };
    for (const c of found) {
      const target = picked[c.id];
      if (!target) continue;
      next[target] = [...(next[target] ?? []), entryOf(c, includePosters)];
    }
    const over = sections.filter((s) => (next[s.id]?.length ?? 0) > (s.maxItems ?? Infinity));
    if (over.length) return setErrors(over.map((s) => t('ImportCredits.over', { section: sectionText(s), max: s.maxItems })));
    onChange(next);
    onClose();
  }

  const count = Object.values(picked).filter(Boolean).length;
  return (
    <AdminDialog title={t('ImportCredits.import')} description={t('ImportCredits.dialogDescription')} onClose={onClose}>
      <div className="mt-5 flex flex-col gap-4">
        {BACKEND === 'mock' && <MockBadge>{t('ImportCredits.sample')}</MockBadge>}
        {isLoading && <p className="text-sm text-muted">{t('ImportCredits.looking')}</p>}
        {data && !data.ok && <Errors errors={data.errors} />}
        {data?.ok && found.length === 0 && <p className="text-sm text-muted">{already ? t('ImportCredits.allIn') : t('ImportCredits.noneFound')}</p>}
        {hasPosters && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={includePosters} onChange={(e) => setIncludePosters(e.target.checked)} />
            <span>{t('ImportCredits.includePosters')}</span>
          </label>
        )}
        {found.length > 0 && (
          <ul className="flex max-h-[50dvh] flex-col gap-2 overflow-y-auto pe-1">
            {found.map((c) => {
              const on = Boolean(picked[c.id]);
              const poster = tmdbPosterSrc(c.poster);
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-3 border border-line p-3 text-sm">
                  <label className="flex min-w-0 flex-1 items-start gap-2.5">
                    <input type="checkbox" className="mt-1" checked={on} onChange={(e) => setPicked((p) => ({ ...p, [c.id]: e.target.checked ? defaultSection(c, sections) : '' }))} />
                    {poster && (
                      <img
                        src={poster}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className={`h-14 w-9 shrink-0 rounded-sm border border-line/60 object-cover transition-opacity ${includePosters ? '' : 'opacity-35'}`}
                      />
                    )}
                    <span className="min-w-0"><span className="font-medium">{c.title}</span>{c.year && <span className="text-muted"> ({c.year})</span>}<span className="block text-muted">{c.role || c.department}{c.media === 'tv' ? ` · ${t('ImportCredits.tv')}` : ''}</span></span>
                  </label>
                  {on && sections.length > 1 && (
                    <select aria-label={t('ImportCredits.addTo', { title: c.title })} value={picked[c.id]} onChange={(e) => setPicked((p) => ({ ...p, [c.id]: e.target.value }))} className="border border-line bg-ink px-2 py-1 text-sm">
                      {sections.map((s) => <option key={s.id} value={s.id}>{sectionText(s)}</option>)}
                    </select>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <Errors errors={errors} />
        <p className="text-xs text-muted">{tmdbNotice()}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common:cancel')}</Button>
          <Button type="button" disabled={!count} onClick={add}>{count ? t('ImportCredits.addCount', { count }) : t('ImportCredits.addCredits')}</Button>
        </div>
      </div>
    </AdminDialog>
  );
}
