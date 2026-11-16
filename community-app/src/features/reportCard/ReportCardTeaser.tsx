import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getReportCardGuide, listReportCardCompanies } from '@/core/reportCard';
import { ButtonLink, Card } from '@/design-system';
import { GuideText, Stars } from './ReportCardParts';
import { useReportCard } from './useReportCard';

/**
 * The report card's place in the Resource Library: the start of the distribution guide beside the top-rated companies.
 * Shows nothing while the module is off (except to the Super Admin, who sees it marked off).
 */
export function ReportCardTeaser() {
  const { viewer, key, access } = useReportCard();
  const guide = useQuery({ queryKey: ['report-card', 'guide', ...key], queryFn: () => getReportCardGuide(viewer), enabled: Boolean(access?.visible) });
  const companies = useQuery({ queryKey: ['report-card', 'companies', ...key], queryFn: () => listReportCardCompanies(viewer), enabled: Boolean(access?.visible) });
  if (!access?.visible) return null;
  const top = (companies.data ?? []).filter((c) => c.reviewCount > 0 && !c.hidden).slice(0, 3);
  return (
    <section aria-labelledby="rc-teaser" className="mb-8">
      <Card className="grid gap-6 p-5 sm:p-6 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <p className="label-caps text-tungsten">Distribution{access.on ? '' : ' · Switched off: only you see this'}</p>
          <h2 id="rc-teaser" className="font-display text-2xl">Distribution guide</h2>
          {guide.data ? <GuideText body={guide.data} limit={1} /> : <p className="text-sm text-muted">The team’s guide to signing with distributors and choosing festivals.</p>}
          <Link to="/resources/report-card" className="self-start text-sm text-tungsten hover:underline">Read the whole guide</Link>
        </div>
        <div className="flex flex-col gap-3">
          <h3 className="font-display text-2xl">Distributor report card</h3>
          <p className="text-sm text-text/90">Members rate the distributors, festivals and sales agents they’ve worked with: paid on time, transparency, and whether they’d go back.</p>
          {top.length > 0 && (
            <ul className="flex flex-col gap-2">
              {top.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 border-t border-line pt-2 text-sm first:border-0 first:pt-0">
                  <Link to={`/resources/report-card/${c.slug}`} className="hover:text-tungsten">{c.name}</Link>
                  <Stars value={c.avgStars} />
                </li>
              ))}
            </ul>
          )}
          <ButtonLink to="/resources/report-card" variant="secondary" className="self-start">Open the report card</ButtonLink>
        </div>
      </Card>
    </section>
  );
}
