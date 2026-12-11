import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { getReportCardGuide, listReportCardCompanies } from '@/core/reportCard';
import { useT } from '@/core/i18n';
import { ButtonLink, Card } from '@/design-system';
import { GuideText, Stars } from './ReportCardParts';
import { useReportCard } from './useReportCard';

/**
 * The report card's place in the Resource Library: the start of the distribution guide beside the top-rated companies.
 * Shows nothing while the module is off (except to the Super Admin, who sees it marked off).
 */
export function ReportCardTeaser() {
  const { viewer, key, access } = useReportCard();
  const { t } = useT('reportCard');
  const guide = useQuery({ queryKey: ['report-card', 'guide', ...key], queryFn: () => getReportCardGuide(viewer), enabled: Boolean(access?.visible) });
  const companies = useQuery({ queryKey: ['report-card', 'companies', ...key], queryFn: () => listReportCardCompanies(viewer), enabled: Boolean(access?.visible) });
  if (!access?.visible) return null;
  const top = (companies.data ?? []).filter((c) => c.reviewCount > 0 && !c.hidden).slice(0, 3);
  return (
    <section aria-labelledby="rc-teaser" className="mb-8">
      <Card className="grid gap-6 p-5 sm:p-6 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <p className="label-caps text-tungsten">{access.on ? t('Teaser.eyebrow') : t('Teaser.eyebrowOff')}</p>
          <h2 id="rc-teaser" className="font-display text-2xl">{t('Guide.title')}</h2>
          {guide.data ? <GuideText body={guide.data} limit={1} /> : <p className="text-sm text-muted">{t('Teaser.guideFallback')}</p>}
          <Link to="/resources/report-card" className="self-start text-sm text-tungsten hover:underline">{t('Teaser.readGuide')}</Link>
        </div>
        <div className="flex flex-col gap-3">
          <h3 className="font-display text-2xl">{t('Page.title')}</h3>
          <p className="text-sm text-text/90">{t('Teaser.about')}</p>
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
          <ButtonLink to="/resources/report-card" variant="secondary" className="self-start">{t('Teaser.open')}</ButtonLink>
        </div>
      </Card>
    </section>
  );
}
